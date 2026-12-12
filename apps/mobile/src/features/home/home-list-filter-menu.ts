import { orderPinnedEnvironmentsFirst } from "@t3tools/client-runtime/state/presentation";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import type { ThreadListStatusFilter } from "../../persistence/mobile-preferences";
import { m, type MessageResolver } from "../../i18n/messages";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return orderPinnedEnvironmentsFirst(
    Arr.sort(
      environments
        .filter((environment) => environment.isEnabled)
        .map((environment) => ({
          environmentId: environment.environmentId,
          label: environment.environmentLabel,
          connectionState: environment.connectionState,
          isPinned: environment.isPinned,
        })),
      Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
    ),
    (environment) => environment.isPinned,
  );
}

export interface HomeListFilterMenuProject {
  readonly key: string;
  readonly label: string;
}

export interface HomeListFilterMenuStatus {
  readonly value: ThreadListStatusFilter;
  readonly label: string;
}

export const THREAD_LIST_STATUS_FILTER_OPTIONS: ReadonlyArray<HomeListFilterMenuStatus> = [
  { value: "running", label: msg("Running") },
  { value: "completed", label: msg("Completed") },
  { value: "stopped", label: msg("Stopped") },
  { value: "failed", label: msg("Failed") },
];

export function threadListStatusFilterLabel(
  status: ThreadListStatusFilter,
  resolve: MessageResolver = m,
): string {
  const option = THREAD_LIST_STATUS_FILTER_OPTIONS.find((candidate) => candidate.value === status);
  return option ? resolve(option.label) : status;
}

export function buildHomeListFilterMenuItems(
  props: {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
    readonly selectedEnvironmentId: EnvironmentId | null;
    readonly selectedProjectKey: string | null;
    readonly selectedStatus: ThreadListStatusFilter | null;
    readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
    readonly onProjectChange: (projectKey: string | null) => void;
    readonly onStatusChange: (status: ThreadListStatusFilter | null) => void;
    readonly onSelectThreads?: () => void;
  },
  resolve: MessageResolver = m,
): AppBarMenuItem[] {
  const items: AppBarMenuItem[] = [
    ...(props.onSelectThreads
      ? [
          {
            id: "select-threads",
            title: resolve(msg("Select threads")),
            icon: "checkmark.circle",
            onPress: props.onSelectThreads,
          },
        ]
      : []),
    {
      id: "environment",
      title: resolve(msg({ context: "filter menu heading" })`Environment`),
      items: [
        {
          id: "all-environments",
          title: resolve(msg("All environments")),
          subtitle: resolve(msg("Show threads from every environment")),
          selected: props.selectedEnvironmentId === null,
          onPress: () => props.onEnvironmentChange(null),
        },
        ...props.environments.map((environment) => ({
          id: `environment:${environment.environmentId}`,
          title: environment.label,
          selected: props.selectedEnvironmentId === environment.environmentId,
          onPress: () => props.onEnvironmentChange(environment.environmentId),
        })),
      ],
    },
  ];

  if (props.projects.length > 0) {
    items.push({
      id: "project",
      title: resolve(msg({ context: "filter menu heading" })`Project`),
      items: [
        {
          id: "project:all",
          title: resolve(msg("All projects")),
          subtitle: resolve(msg("Show threads from every project")),
          selected: props.selectedProjectKey === null,
          onPress: () => props.onProjectChange(null),
        },
        ...props.projects.map((project) => ({
          id: `project:${project.key}`,
          title: project.label,
          selected: props.selectedProjectKey === project.key,
          onPress: () => props.onProjectChange(project.key),
        })),
      ],
    });
  }

  items.push({
    id: "status",
    title: resolve(msg({ context: "filter menu heading" })`Status`),
    items: [
      {
        id: "status:all",
        title: resolve(msg("All statuses")),
        subtitle: resolve(msg("Show threads in every status")),
        selected: props.selectedStatus === null,
        onPress: () => props.onStatusChange(null),
      },
      ...THREAD_LIST_STATUS_FILTER_OPTIONS.map((status) => ({
        id: `status:${status.value}`,
        title: resolve(status.label),
        selected: props.selectedStatus === status.value,
        onPress: () => props.onStatusChange(status.value),
      })),
    ],
  });

  return items;
}
