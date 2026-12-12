import { type ProjectId, type ServerSettingsPatch, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as Settings from "../serverSettings.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

/**
 * One-time startup sweep that clears dead (missing, deleted, or archived) Superbot thread IDs
 * from persisted server settings (`superbotThreadId`, `voiceRouterThreadId`, and dead entries in
 * `superbotThreadIdsByProject`). Any transient projection read error aborts the sweep without
 * modifying settings.
 */
export const sweep = Effect.gen(function* () {
  const serverSettings = yield* Settings.ServerSettingsService;
  const projections = yield* ProjectionStore.ProjectionStoreV2;

  const settings = yield* serverSettings.getSettings;
  const projectEntries = Object.entries(settings.superbotThreadIdsByProject).map(
    ([projectId, threadId]) => [projectId as ProjectId, threadId] as const,
  );

  const configuredThreadIds = new Set<ThreadId>();
  if (settings.superbotThreadId !== null) configuredThreadIds.add(settings.superbotThreadId);
  if (settings.voiceRouterThreadId !== null) configuredThreadIds.add(settings.voiceRouterThreadId);
  for (const [, threadId] of projectEntries) {
    configuredThreadIds.add(threadId);
  }
  if (configuredThreadIds.size === 0) return;

  const liveThreadIds = new Set<ThreadId>();
  for (const threadId of configuredThreadIds) {
    const shell = yield* projections.getThreadShell(threadId);
    if (shell !== null && shell.archivedAt === null) {
      liveThreadIds.add(threadId);
    }
  }

  const deadSuperbotThreadId =
    settings.superbotThreadId !== null && !liveThreadIds.has(settings.superbotThreadId);
  const deadVoiceRouterThreadId =
    settings.voiceRouterThreadId !== null && !liveThreadIds.has(settings.voiceRouterThreadId);
  const deadProjectIds = projectEntries
    .filter(([, threadId]) => !liveThreadIds.has(threadId))
    .map(([projectId]) => projectId);

  if (!deadSuperbotThreadId && !deadVoiceRouterThreadId && deadProjectIds.length === 0) {
    return;
  }

  const patch: ServerSettingsPatch = {
    ...(deadSuperbotThreadId ? { superbotThreadId: null } : {}),
    ...(deadVoiceRouterThreadId ? { voiceRouterThreadId: null } : {}),
    ...(deadProjectIds.length > 0
      ? {
          superbotThreadIdsByProject: Object.fromEntries(
            deadProjectIds.map((projectId) => [projectId, null]),
          ),
        }
      : {}),
  };

  yield* serverSettings.updateSettings(patch);
  yield* Effect.logInfo("Swept dead Superbot thread IDs from server settings.", {
    clearedSuperbotThreadId: deadSuperbotThreadId,
    clearedVoiceRouterThreadId: deadVoiceRouterThreadId,
    clearedProjectCount: deadProjectIds.length,
  });
}).pipe(
  Effect.asVoid,
  Effect.catchCause((cause) =>
    Effect.logWarning("Failed to sweep dead Superbot thread IDs from server settings.", cause),
  ),
);
