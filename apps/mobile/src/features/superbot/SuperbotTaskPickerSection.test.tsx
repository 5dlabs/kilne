import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({
  View: ({
    children,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
  }) => <div aria-label={accessibilityLabel}>{children}</div>,
  Pressable: ({
    children,
    accessibilityLabel,
    onPress,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
    onPress?: () => void;
  }) => (
    <button type="button" aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
  TextInput: ({
    accessibilityLabel,
    value,
    onChangeText,
    placeholder,
  }: {
    accessibilityLabel?: string;
    value?: string;
    onChangeText?: (text: string) => void;
    placeholder?: string;
  }) => (
    <input
      aria-label={accessibilityLabel}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(event) => onChangeText?.(event.target.value)}
    />
  ),
}));

vi.mock("../../components/ui/AppSymbol", () => ({
  SymbolView: ({ name }: { name: string }) => <span data-symbol={name} />,
}));

vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

vi.mock("../../components/ui/Button", () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));

vi.mock("../../components/ui/ListSection", () => ({
  ListSection: ({
    title,
    footer,
    children,
  }: {
    title?: string;
    footer?: string;
    children?: ReactNode;
  }) => (
    <section aria-label={title}>
      {children}
      {footer ? <footer>{footer}</footer> : null}
    </section>
  ),
}));

vi.mock("../../components/ui/ListChoiceRow", () => ({
  ListChoiceRow: ({
    label,
    description,
    selected,
    onPress,
  }: {
    label: string;
    description?: string;
    selected: boolean;
    onPress: () => void;
  }) => (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-description={description}
      onClick={onPress}
    >
      {label}
      {description ? ` — ${description}` : ""}
    </button>
  ),
}));

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type OrchestrationV2RunStatus,
} from "@t3tools/contracts";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { SuperbotTaskPickerSection } from "./SuperbotTaskPickerSection";

const ENV = EnvironmentId.make("env-mini");
const PROJ_MONO = ProjectId.make("proj-monorepo");
const PROJ_MOBILE = ProjectId.make("proj-mobile");

function threadFixture(input: {
  readonly id: string;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly latestRunStatus?: OrchestrationV2RunStatus;
}): EnvironmentThreadShell {
  return {
    environmentId: ENV,
    id: ThreadId.make(input.id),
    projectId: input.projectId,
    title: input.title,
    providerInstanceId: ProviderInstanceId.make("codex"),
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    runtime: null,
    latestRun: input.latestRunStatus
      ? {
          runId: RunId.make(`run-${input.id}`),
          status: input.latestRunStatus,
          requestedAt: "2026-11-27T12:00:00.000Z",
          startedAt: "2026-11-27T12:00:00.000Z",
          completedAt: null,
          assistantMessageId: null,
        }
      : null,
  } as unknown as EnvironmentThreadShell;
}

function projectFixture(id: ProjectId, title: string): EnvironmentProject {
  return {
    environmentId: ENV,
    id,
    title,
    archivedAt: null,
  } as unknown as EnvironmentProject;
}

const PROJECTS: ReadonlyArray<EnvironmentProject> = [
  projectFixture(PROJ_MONO, "monorepo"),
  projectFixture(PROJ_MOBILE, "mobile-app"),
];

const THREADS: ReadonlyArray<EnvironmentThreadShell> = [
  threadFixture({
    id: "t-failed-mono",
    projectId: PROJ_MONO,
    title: "Fix monorepo tests",
    latestRunStatus: "failed",
  }),
  threadFixture({
    id: "t-done-mono",
    projectId: PROJ_MONO,
    title: "Ship monorepo docs",
    latestRunStatus: "completed",
  }),
  threadFixture({
    id: "t-failed-mobile",
    projectId: PROJ_MOBILE,
    title: "Expo Go smoke check",
    latestRunStatus: "failed",
  }),
  threadFixture({
    id: "t-idle-mobile",
    projectId: PROJ_MOBILE,
    title: "Backlog triage",
  }),
];

const ENV_LABELS = new Map<EnvironmentId, string>([[ENV, "Mac Mini"]]);

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  if (host) {
    host.remove();
    host = null;
  }
});

function mountPicker(options?: {
  readonly watchedKey?: string | null;
  readonly onSelectWatchedKey?: (key: string | null) => void;
}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const onSelectWatchedKey = options?.onSelectWatchedKey ?? vi.fn();
  act(() => {
    root!.render(
      <SuperbotTaskPickerSection
        watchableThreads={THREADS}
        projects={PROJECTS}
        watchedKey={options?.watchedKey ?? null}
        onSelectWatchedKey={onSelectWatchedKey}
        environmentLabelById={ENV_LABELS}
      />,
    );
  });
  return { host, onSelectWatchedKey };
}

function findButton(container: HTMLElement, textOrLabel: string): HTMLButtonElement {
  const buttons = [...container.querySelectorAll("button")];
  const match = buttons.find(
    (btn) =>
      btn.getAttribute("aria-label") === textOrLabel || btn.textContent?.includes(textOrLabel),
  );
  if (!match) {
    throw new Error(
      `Button "${textOrLabel}" not found. Available: ${buttons
        .map((b) => `[aria-label=${b.getAttribute("aria-label") ?? ""}] ${b.textContent ?? ""}`)
        .join(" | ")}`,
    );
  }
  return match;
}

function visibleRadioRows(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[role="radio"]')].map((el) => el.textContent ?? "");
}

describe("SuperbotTaskPickerSection", () => {
  it("defaults to Status: All and Project: All, combines filters with AND, clears independently, and keeps selected task context when hidden", () => {
    const selectedKey = scopedThreadKey(ENV, ThreadId.make("t-done-mono"));
    const { host: container, onSelectWatchedKey } = mountPicker({ watchedKey: selectedKey });

    // Default shows all 4 threads plus "All threads (no focus)"
    expect(container.textContent).toContain("Status: All");
    expect(container.textContent).toContain("Project: All");
    expect(visibleRadioRows(container)).toHaveLength(5);

    // Pick Status -> Failed
    act(() => findButton(container, "Status: All").click());
    act(() => findButton(container, "Failed (2)").click());
    expect(container.textContent).toContain("Status: Failed");
    const afterStatus = visibleRadioRows(container);
    expect(afterStatus.some((row) => row.includes("Fix monorepo tests"))).toBe(true);
    expect(afterStatus.some((row) => row.includes("Expo Go smoke check"))).toBe(true);
    expect(afterStatus.some((row) => row.includes("Ship monorepo docs"))).toBe(false);
    expect(afterStatus.some((row) => row.includes("Backlog triage"))).toBe(false);
    // Selected thread was hidden by Status: Failed, so context is preserved and surfaced cleanly
    expect(container.textContent).toContain("Active context kept: Ship monorepo docs");
    expect(onSelectWatchedKey).not.toHaveBeenCalled();

    // Combine with Project -> monorepo (AND)
    act(() => findButton(container, "Project: All").click());
    act(() => findButton(container, "monorepo (2)").click());
    expect(container.textContent).toContain("Project: monorepo");
    const afterBoth = visibleRadioRows(container);
    expect(afterBoth.some((row) => row.includes("Fix monorepo tests"))).toBe(true);
    expect(afterBoth.some((row) => row.includes("Expo Go smoke check"))).toBe(false);
    expect(afterBoth.some((row) => row.includes("Ship monorepo docs"))).toBe(false);
    expect(onSelectWatchedKey).not.toHaveBeenCalled();

    // Clear Status independently while keeping Project: monorepo active
    act(() => findButton(container, "Clear status filter").click());
    expect(container.textContent).toContain("Status: All");
    expect(container.textContent).toContain("Project: monorepo");
    const afterClearStatus = visibleRadioRows(container);
    expect(afterClearStatus.some((row) => row.includes("Fix monorepo tests"))).toBe(true);
    expect(afterClearStatus.some((row) => row.includes("Ship monorepo docs"))).toBe(true);
    expect(afterClearStatus.some((row) => row.includes("Expo Go smoke check"))).toBe(false);
    expect(container.textContent).not.toContain("Active context kept:");

    // Choose Status: Idle + Project: monorepo -> honest empty state, context still preserved
    act(() => findButton(container, "Status: All").click());
    act(() => findButton(container, "Idle (1)").click());
    expect(container.textContent).toContain("No threads match the current filters.");
    expect(container.textContent).toContain("Active context kept: Ship monorepo docs");
    expect(onSelectWatchedKey).not.toHaveBeenCalled();

    // Clear filters from empty state restores all threads without dropping selected task
    act(() => findButton(container, "Clear filters").click());
    expect(container.textContent).toContain("Status: All");
    expect(container.textContent).toContain("Project: All");
    expect(visibleRadioRows(container)).toHaveLength(5);
    expect(onSelectWatchedKey).not.toHaveBeenCalled();
  });
});
