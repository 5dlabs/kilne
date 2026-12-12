import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { SuperbotTaskStatus } from "@t3tools/shared/superbotTaskPicker";

import { scopedThreadKey } from "../../lib/scopedEntities";

export type SuperbotPickerStatus = SuperbotTaskStatus;

export interface SuperbotStatusFilterOption {
  readonly value: SuperbotPickerStatus;
  readonly label: string;
  readonly count: number;
}

export interface SuperbotProjectFilterOption {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly name: string;
  readonly label: string;
  readonly count: number;
}

export type SuperbotFilterableThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "projectId"
  | "title"
  | "providerInstanceId"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "runtime"
  | "latestRun"
>;

export type SuperbotFilterableProject = Pick<
  EnvironmentProject,
  "environmentId" | "id" | "title" | "archivedAt"
>;

export const SUPERBOT_STATUS_LABELS: Readonly<Record<SuperbotPickerStatus, string>> = {
  running: "Running",
  waiting: "Waiting",
  completed: "Done",
  idle: "Idle",
  failed: "Failed",
  queued: "Queued",
  interrupted: "Stopped",
  starting: "Starting",
  preparing: "Preparing",
};

const PRIMARY_STATUS_ORDER: ReadonlyArray<SuperbotPickerStatus> = [
  "running",
  "waiting",
  "completed",
  "idle",
  "failed",
];

const EXTRA_STATUS_ORDER: ReadonlyArray<SuperbotPickerStatus> = [
  "queued",
  "interrupted",
  "starting",
  "preparing",
];

export function scopedProjectKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}::${projectId}`;
}

/**
 * Resolves a watchable thread's real orchestration status without inventing synthetic mappings.
 */
export function resolveSuperbotThreadStatus(
  thread: Pick<
    SuperbotFilterableThread,
    "hasPendingApprovals" | "hasPendingUserInput" | "runtime" | "latestRun"
  >,
): SuperbotPickerStatus {
  const runtimeStatus = thread.runtime?.status ?? null;
  const latestStatus = thread.latestRun?.status ?? null;

  if (
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    runtimeStatus === "waiting" ||
    latestStatus === "waiting"
  ) {
    return "waiting";
  }
  if (runtimeStatus === "running" && !thread.latestRun?.turnEnded) {
    return "running";
  }
  if (runtimeStatus === "starting" || latestStatus === "starting") {
    return "starting";
  }
  if (runtimeStatus === "preparing" || latestStatus === "preparing") {
    return "preparing";
  }
  if (runtimeStatus === "queued" || latestStatus === "queued") {
    return "queued";
  }
  if (
    Boolean(thread.runtime?.lastError) ||
    runtimeStatus === "failed" ||
    latestStatus === "failed"
  ) {
    return "failed";
  }
  if (runtimeStatus === "completed" || latestStatus === "completed") {
    return "completed";
  }
  if (
    runtimeStatus === "interrupted" ||
    runtimeStatus === "cancelled" ||
    runtimeStatus === "rolled_back" ||
    latestStatus === "interrupted" ||
    latestStatus === "cancelled" ||
    latestStatus === "rolled_back"
  ) {
    return "interrupted";
  }
  return "idle";
}

/**
 * Surfaces the core orchestration statuses (Running, Waiting, Done, Idle, Failed) plus any
 * additional existing statuses currently present in watchable threads (or currently selected).
 */
export function deriveSuperbotStatusFilterOptions(
  threads: ReadonlyArray<SuperbotFilterableThread>,
  activeStatus: SuperbotPickerStatus | null = null,
): ReadonlyArray<SuperbotStatusFilterOption> {
  const counts = new Map<SuperbotPickerStatus, number>();
  for (const thread of threads) {
    const status = resolveSuperbotThreadStatus(thread);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  const options: SuperbotStatusFilterOption[] = PRIMARY_STATUS_ORDER.map((status) => ({
    value: status,
    label: SUPERBOT_STATUS_LABELS[status],
    count: counts.get(status) ?? 0,
  }));

  for (const status of EXTRA_STATUS_ORDER) {
    const count = counts.get(status) ?? 0;
    if (count > 0 || activeStatus === status) {
      options.push({
        value: status,
        label: SUPERBOT_STATUS_LABELS[status],
        count,
      });
    }
  }

  return options;
}

/**
 * Builds a deterministic sorted list of existing projects for the picker dropdown,
 * disambiguating duplicate names across multiple connected environments.
 */
export function deriveSuperbotProjectFilterOptions(input: {
  readonly projects: ReadonlyArray<SuperbotFilterableProject>;
  readonly threads: ReadonlyArray<SuperbotFilterableThread>;
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string>;
  readonly activeProjectKey?: string | null;
}): ReadonlyArray<SuperbotProjectFilterOption> {
  const threadCounts = new Map<string, number>();
  const threadRefsByKey = new Map<
    string,
    { readonly environmentId: EnvironmentId; readonly projectId: ProjectId }
  >();
  for (const thread of input.threads) {
    const key = scopedProjectKey(thread.environmentId, thread.projectId);
    threadCounts.set(key, (threadCounts.get(key) ?? 0) + 1);
    if (!threadRefsByKey.has(key)) {
      threadRefsByKey.set(key, {
        environmentId: thread.environmentId,
        projectId: thread.projectId,
      });
    }
  }

  const entries = new Map<
    string,
    {
      readonly key: string;
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly name: string;
      readonly count: number;
    }
  >();

  for (const project of input.projects) {
    const key = scopedProjectKey(project.environmentId, project.id);
    const count = threadCounts.get(key) ?? 0;
    if (project.archivedAt != null && count === 0 && input.activeProjectKey !== key) {
      continue;
    }
    const name = project.title.trim() || String(project.id);
    entries.set(key, {
      key,
      environmentId: project.environmentId,
      projectId: project.id,
      name,
      count,
    });
  }

  for (const [key, ref] of threadRefsByKey) {
    if (entries.has(key)) continue;
    entries.set(key, {
      key,
      environmentId: ref.environmentId,
      projectId: ref.projectId,
      name: String(ref.projectId),
      count: threadCounts.get(key) ?? 0,
    });
  }

  const nameCounts = new Map<string, number>();
  for (const entry of entries.values()) {
    const normalized = entry.name.toLowerCase();
    nameCounts.set(normalized, (nameCounts.get(normalized) ?? 0) + 1);
  }

  return [...entries.values()]
    .map((entry): SuperbotProjectFilterOption => {
      const duplicateName = (nameCounts.get(entry.name.toLowerCase()) ?? 0) > 1;
      const envLabel = input.environmentLabelById?.get(entry.environmentId) ?? entry.environmentId;
      return {
        ...entry,
        label: duplicateName ? `${entry.name} · ${envLabel}` : entry.name,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}

export interface FilteredSuperbotPickerResult<T extends SuperbotFilterableThread> {
  readonly threads: ReadonlyArray<T>;
  readonly hasActiveFilters: boolean;
  readonly selectedHiddenByFilters: boolean;
}

/**
 * Filters watchable threads with AND semantics across Status, Project, and Search.
 * Never mutates or clears the currently selected watched thread; reports whether active
 * filters currently hide the selected thread.
 */
export function filterSuperbotPickerThreads<T extends SuperbotFilterableThread>(input: {
  readonly threads: ReadonlyArray<T>;
  readonly statusFilter: SuperbotPickerStatus | null;
  readonly projectFilterKey: string | null;
  readonly searchQuery?: string;
  readonly selectedKey?: string | null;
  readonly projectNameByKey?: ReadonlyMap<string, string>;
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string>;
}): FilteredSuperbotPickerResult<T> {
  const normalizedQuery = (input.searchQuery ?? "").trim().toLowerCase();
  const hasActiveFilters =
    input.statusFilter !== null || input.projectFilterKey !== null || normalizedQuery.length > 0;

  const filtered = input.threads.filter((thread) => {
    if (input.statusFilter !== null && resolveSuperbotThreadStatus(thread) !== input.statusFilter) {
      return false;
    }
    const projectKey = scopedProjectKey(thread.environmentId, thread.projectId);
    if (input.projectFilterKey !== null && projectKey !== input.projectFilterKey) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const projectName = input.projectNameByKey?.get(projectKey) ?? "";
      const envLabel = input.environmentLabelById?.get(thread.environmentId) ?? "";
      const haystack =
        `${thread.title} ${projectName} ${envLabel} ${thread.providerInstanceId}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  const selectedKey = input.selectedKey ?? null;
  const selectedExists =
    selectedKey !== null &&
    input.threads.some(
      (thread) => scopedThreadKey(thread.environmentId, thread.id) === selectedKey,
    );
  const selectedVisible =
    selectedKey !== null &&
    filtered.some((thread) => scopedThreadKey(thread.environmentId, thread.id) === selectedKey);

  return {
    threads: filtered,
    hasActiveFilters,
    selectedHiddenByFilters: hasActiveFilters && selectedExists && !selectedVisible,
  };
}
