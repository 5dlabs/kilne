import type { SuperbotWorkspaceThread } from "@t3tools/client-runtime/voice-conversation";
import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ServerConfig,
  ThreadId,
  TrimmedNonEmptyString,
  type ModelSelection,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveSuperbotHarnessModelOptions,
  formatSuperbotModelLabel,
  isSameSuperbotModelSelection,
  resolveConfiguredSuperbotThreadId,
  resolveDedicatedSuperbotOwner,
  resolveProjectIdForSuperbotThread,
  resolveScopedSuperbotProjectId,
  resolveSuperbotConversationThreadId,
  resolveSuperbotModelSelection,
} from "./superbotSession.logic";
import { superbotTalkBlock } from "./talk/superbotTalk.logic";

const ENV_A = EnvironmentId.make("env-mini");
const ENV_B = EnvironmentId.make("env-cloud");
const THREAD_SUPER = ThreadId.make("thread-superbot");
const THREAD_LEGACY = ThreadId.make("thread-legacy-router");
const THREAD_TASK_1 = ThreadId.make("thread-task-1");
const THREAD_TASK_2 = ThreadId.make("thread-task-2");
const decodeServerConfig = Schema.decodeUnknownSync(ServerConfig);

function threadFixture(input: {
  readonly environmentId?: EnvironmentId;
  readonly id: ThreadId;
  readonly title: string;
  readonly instanceId?: string;
  readonly model?: string;
  readonly updatedAt?: string;
}): SuperbotWorkspaceThread {
  const instanceId = ProviderInstanceId.make(input.instanceId ?? "codex");
  return {
    environmentId: input.environmentId ?? ENV_A,
    id: input.id,
    title: input.title,
    archivedAt: null,
    deletedAt: null,
    updatedAt: input.updatedAt ?? "2026-11-27T12:00:00.000Z",
    providerInstanceId: instanceId,
    modelSelection: {
      instanceId,
      model: TrimmedNonEmptyString.make(input.model ?? "gpt-5.4"),
    },
    latestRun: null,
    runtime: null,
    lineage: { kind: "root" },
  } as unknown as SuperbotWorkspaceThread;
}

function providerFixture(input: {
  readonly instanceId: string;
  readonly driver: string;
  readonly displayName?: string;
  readonly enabled?: boolean;
  readonly status?: ServerProvider["status"];
  readonly models: ReadonlyArray<{
    readonly slug: string;
    readonly name: string;
    readonly shortName?: string;
    readonly isDefault?: boolean;
  }>;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.instanceId),
    driver: ProviderDriverKind.make(input.driver),
    ...(input.displayName ? { displayName: TrimmedNonEmptyString.make(input.displayName) } : {}),
    enabled: input.enabled ?? true,
    installed: true,
    version: null,
    status: input.status ?? "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-27T12:00:00.000Z",
    models: input.models.map((model) => ({
      slug: TrimmedNonEmptyString.make(model.slug),
      name: TrimmedNonEmptyString.make(model.name),
      ...(model.shortName ? { shortName: TrimmedNonEmptyString.make(model.shortName) } : {}),
      ...(model.isDefault !== undefined ? { isDefault: model.isDefault } : {}),
      isCustom: false,
      capabilities: null,
    })),
    slashCommands: [],
    skills: [],
  } as unknown as ServerProvider;
}

describe("resolveConfiguredSuperbotThreadId", () => {
  it("prefers canonical superbotThreadId over legacy voiceRouterThreadId", () => {
    expect(
      resolveConfiguredSuperbotThreadId({
        superbotThreadId: THREAD_SUPER,
        voiceRouterThreadId: THREAD_LEGACY,
      }),
    ).toBe(THREAD_SUPER);
  });

  it("falls back to voiceRouterThreadId when superbotThreadId is absent", () => {
    expect(resolveConfiguredSuperbotThreadId({ voiceRouterThreadId: THREAD_LEGACY })).toBe(
      THREAD_LEGACY,
    );
  });

  it("returns null when neither setting is configured", () => {
    expect(resolveConfiguredSuperbotThreadId({ voiceRouterThreadId: null })).toBeNull();
    expect(resolveConfiguredSuperbotThreadId(null)).toBeNull();
  });
});

describe("resolveSuperbotConversationThreadId", () => {
  const THREAD_PROVISIONED = ThreadId.make("thread-provisioned");

  it("prefers superbotThreadId -> provisionedThreadId -> voiceRouterThreadId and skips unavailable IDs", () => {
    expect(
      resolveSuperbotConversationThreadId({
        superbotThreadId: THREAD_SUPER,
        provisionedThreadId: THREAD_PROVISIONED,
        voiceRouterThreadId: THREAD_LEGACY,
      }),
    ).toBe(THREAD_SUPER);

    expect(
      resolveSuperbotConversationThreadId({
        superbotThreadId: THREAD_SUPER,
        provisionedThreadId: THREAD_PROVISIONED,
        voiceRouterThreadId: THREAD_LEGACY,
        unavailableThreadIds: [THREAD_SUPER],
      }),
    ).toBe(THREAD_PROVISIONED);

    expect(
      resolveSuperbotConversationThreadId({
        superbotThreadId: THREAD_SUPER,
        provisionedThreadId: THREAD_PROVISIONED,
        voiceRouterThreadId: THREAD_LEGACY,
        unavailableThreadIds: new Set([THREAD_SUPER, THREAD_PROVISIONED]),
      }),
    ).toBe(THREAD_LEGACY);

    expect(
      resolveSuperbotConversationThreadId({
        superbotThreadId: THREAD_SUPER,
        unavailableThreadIds: [THREAD_SUPER],
      }),
    ).toBeNull();
  });
});

describe("resolveDedicatedSuperbotOwner", () => {
  it("resolves only the dedicated Superbot conversation and keeps ordinary task threads separate", () => {
    const threads = [
      threadFixture({ id: THREAD_SUPER, title: "Kilne" }),
      threadFixture({ id: THREAD_TASK_1, title: "Fix mobile tests" }),
      threadFixture({ id: THREAD_TASK_2, title: "Ship desktop polish" }),
    ];
    const serverConfigs = new Map([
      [ENV_A, { settings: { superbotThreadId: THREAD_SUPER, voiceRouterThreadId: null } }],
    ]);

    const owner = resolveDedicatedSuperbotOwner({ threads, serverConfigs });
    expect(owner.isDedicatedSuperThread).toBe(true);
    expect(owner.superbotThread?.id).toBe(THREAD_SUPER);
    expect(owner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1, THREAD_TASK_2]);
  });

  it("returns null superbotThread instead of falling back to an ordinary task thread when unconfigured", () => {
    const threads = [
      threadFixture({ id: THREAD_TASK_1, title: "Fix mobile tests" }),
      threadFixture({ id: THREAD_TASK_2, title: "Ship desktop polish" }),
    ];
    const serverConfigs = new Map([[ENV_A, { settings: { voiceRouterThreadId: null } }]]);

    const owner = resolveDedicatedSuperbotOwner({ threads, serverConfigs });
    expect(owner.isDedicatedSuperThread).toBe(false);
    expect(owner.superbotThread).toBeNull();
    expect(owner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1, THREAD_TASK_2]);
  });

  it("supports legacy voiceRouterThreadId across multiple environments", () => {
    const threads = [
      threadFixture({ environmentId: ENV_A, id: THREAD_TASK_1, title: "Task A" }),
      threadFixture({ environmentId: ENV_B, id: THREAD_LEGACY, title: "Voice Router" }),
    ];
    const serverConfigs = new Map([
      [ENV_A, { settings: { voiceRouterThreadId: null } }],
      [ENV_B, { settings: { voiceRouterThreadId: THREAD_LEGACY } }],
    ]);

    const owner = resolveDedicatedSuperbotOwner({ threads, serverConfigs });
    expect(owner.isDedicatedSuperThread).toBe(true);
    expect(owner.superbotThread?.environmentId).toBe(ENV_B);
    expect(owner.superbotThread?.id).toBe(THREAD_LEGACY);
    expect(owner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1]);
  });

  it("preserves superbotThreadId through ServerConfig wire decode when legacy voiceRouterThreadId points elsewhere", () => {
    const wireServerConfig = {
      environment: {
        environmentId: ENV_A,
        label: "Mini",
        platform: { os: "darwin", arch: "arm64", machine: "mac-mini" },
        serverVersion: "0.1.9",
        capabilities: {
          voiceRealtime: true,
          liveKitVoiceRuntime: true,
        },
      },
      auth: {
        policy: "desktop-managed-local",
        bootstrapMethods: [],
        sessionMethods: ["bearer-access-token"],
        sessionCookieName: "t3_session",
      },
      cwd: "/Users/edge/t3code",
      keybindingsConfigPath: "/Users/edge/.t3/keybindings.json",
      keybindings: [],
      issues: [],
      providers: [],
      availableEditors: [],
      observability: {
        logsDirectoryPath: "/Users/edge/.t3/logs",
        localTracingEnabled: false,
        otlpTracesEnabled: false,
        otlpMetricsEnabled: false,
      },
      settings: {
        superbotThreadId: THREAD_SUPER,
        voiceRouterThreadId: THREAD_LEGACY,
      },
    };
    const decodedConfig = decodeServerConfig(wireServerConfig);
    expect(decodedConfig.settings.superbotThreadId).toBe(THREAD_SUPER);
    expect(decodedConfig.settings.voiceRouterThreadId).toBe(THREAD_LEGACY);

    const threads = [
      threadFixture({ environmentId: ENV_A, id: THREAD_SUPER, title: "Kilne" }),
      threadFixture({ environmentId: ENV_A, id: THREAD_TASK_1, title: "Ordinary task" }),
    ];
    const owner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs: new Map([[ENV_A, decodedConfig]]),
    });
    expect(owner.isDedicatedSuperThread).toBe(true);
    expect(owner.superbotThread?.id).toBe(THREAD_SUPER);
    expect(owner.superbotThread?.title).toBe("Kilne");
    expect(
      superbotTalkBlock({
        connected: true,
        canOperate: true,
        canRead: true,
        serverRealtime: decodedConfig.environment.capabilities.voiceRealtime === true,
        serverLiveKit: decodedConfig.environment.capabilities.liveKitVoiceRuntime === true,
        modelAvailable: true,
        hasDedicatedThread: owner.superbotThread !== null,
        nativeLiveKit: true,
        liveVerified: true,
      }),
    ).toBeNull();
  });
});

describe("Superbot independent T3 harness/model selection", () => {
  const providers = [
    providerFixture({
      instanceId: "claude-main",
      driver: "claudeAgent",
      displayName: "Claude",
      models: [
        { slug: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", shortName: "Sonnet 4.6" },
        {
          slug: "claude-opus-4-6",
          name: "Claude Opus 4.6",
          shortName: "Opus 4.6",
          isDefault: true,
        },
      ],
    }),
    providerFixture({
      instanceId: "codex-main",
      driver: "codex",
      models: [{ slug: "gpt-5.4", name: "GPT-5.4", isDefault: true }],
    }),
    providerFixture({
      instanceId: "disabled-provider",
      driver: "cursor",
      enabled: false,
      status: "disabled",
      models: [{ slug: "auto", name: "Auto" }],
    }),
  ];

  it("derives enabled T3 harness/model options sorted by harness with defaults first", () => {
    const options = deriveSuperbotHarnessModelOptions(providers);
    expect(options.map((o) => `${o.providerLabel} · ${o.modelLabel}`)).toEqual([
      "Claude · Opus 4.6",
      "Claude · Sonnet 4.6",
      "Codex · GPT-5.4",
    ]);
  });

  it("uses Superbot's dedicated thread model or pending draft override independently of any watched task", () => {
    const superbotThread = threadFixture({
      id: THREAD_SUPER,
      title: "Kilne",
      instanceId: "codex-main",
      model: "gpt-5.4",
    });
    const override: ModelSelection = {
      instanceId: ProviderInstanceId.make("claude-main"),
      model: TrimmedNonEmptyString.make("claude-opus-4-6"),
    };

    expect(resolveSuperbotModelSelection({ superbotThread })).toEqual(
      superbotThread.modelSelection,
    );
    expect(
      resolveSuperbotModelSelection({ superbotThread, draftModelSelection: override }),
    ).toEqual(override);
    expect(isSameSuperbotModelSelection(override, superbotThread.modelSelection)).toBe(false);
    expect(formatSuperbotModelLabel(override, providers)).toBe("Claude · Opus 4.6");
  });

  it("isolates per-project Superbot owners and excludes all project Superbot threads from watchable tasks", () => {
    const projectAlpha = ProjectId.make("project-alpha");
    const projectBeta = ProjectId.make("project-beta");
    const superAlpha = ThreadId.make("thread-super-alpha");
    const superBeta = ThreadId.make("thread-super-beta");

    const threads = [
      threadFixture({ id: superAlpha, title: "Kilne · Alpha" }),
      threadFixture({ id: superBeta, title: "Kilne · Beta" }),
      threadFixture({ id: THREAD_TASK_1, title: "Build API" }),
    ];
    const serverConfigs = new Map([
      [
        ENV_A,
        {
          settings: {
            superbotThreadId: THREAD_SUPER,
            voiceRouterThreadId: null,
            superbotThreadIdsByProject: {
              [projectAlpha]: superAlpha,
              [projectBeta]: superBeta,
            },
          },
        },
      ],
    ]);

    const alphaOwner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs,
      projectId: projectAlpha,
    });
    expect(alphaOwner.superbotThread?.id).toBe(superAlpha);
    expect(alphaOwner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1]);

    const betaOwner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs,
      projectId: projectBeta,
    });
    expect(betaOwner.superbotThread?.id).toBe(superBeta);
    expect(betaOwner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1]);
  });

  it("ignores deleted legacy global Superbot IDs and falls back to a live candidate", () => {
    const projectAlpha = ProjectId.make("project-alpha");
    const superAlpha = ThreadId.make("thread-super-alpha");
    const threads = [
      {
        ...threadFixture({ id: THREAD_SUPER, title: "Deleted Global" }),
        deletedAt: "2026-12-01T00:00:00.000Z",
      },
      threadFixture({ id: THREAD_LEGACY, title: "Legacy Router" }),
      threadFixture({ id: superAlpha, title: "Superbot · Alpha" }),
      threadFixture({ id: THREAD_TASK_1, title: "Build API" }),
    ];
    const serverConfigs = new Map([
      [
        ENV_A,
        {
          settings: {
            superbotThreadId: THREAD_SUPER,
            voiceRouterThreadId: THREAD_LEGACY,
            superbotThreadIdsByProject: {
              [projectAlpha]: superAlpha,
            },
          },
        },
      ],
    ]);

    const globalOwner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs,
      projectId: null,
    });
    expect(globalOwner.superbotThread?.id).toBe(THREAD_LEGACY);
    expect(globalOwner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1]);

    const projectOwner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs,
      projectId: projectAlpha,
    });
    expect(projectOwner.superbotThread?.id).toBe(superAlpha);
  });

  it("falls back to a live per-project Superbot thread when global Superbot IDs are dead and projectId is null", () => {
    const projectAlpha = ProjectId.make("project-alpha");
    const projectBeta = ProjectId.make("project-beta");
    const deadAlpha = ThreadId.make("superbot:project:dead-alpha");
    const liveBeta = ThreadId.make("superbot:project:live-beta");
    const threads = [
      {
        ...threadFixture({ id: THREAD_SUPER, title: "Deleted Global" }),
        deletedAt: "2026-12-01T00:00:00.000Z",
      },
      threadFixture({ id: liveBeta, title: "Superbot · Beta" }),
      threadFixture({ id: THREAD_TASK_1, title: "Build API" }),
    ];
    const serverConfigs = new Map([
      [
        ENV_A,
        {
          settings: {
            superbotThreadId: THREAD_SUPER,
            voiceRouterThreadId: THREAD_LEGACY,
            superbotThreadIdsByProject: {
              [projectAlpha]: deadAlpha,
              [projectBeta]: liveBeta,
            },
          },
        },
      ],
    ]);

    const owner = resolveDedicatedSuperbotOwner({
      threads,
      serverConfigs,
      projectId: null,
    });
    expect(owner.isDedicatedSuperThread).toBe(true);
    expect(owner.superbotThread?.id).toBe(liveBeta);
    expect(owner.watchableThreads.map((t) => t.id)).toEqual([THREAD_TASK_1]);
  });
});

describe("resolveScopedSuperbotProjectId", () => {
  const PROJ_A = ProjectId.make("project-a");
  const PROJ_B = ProjectId.make("project-b");
  const SUPER_A = ThreadId.make("thread-super-a");
  const SUPER_B = ThreadId.make("thread-super-b");

  it("prefers a live per-project Superbot thread over a legacy global thread", () => {
    const threads = [
      threadFixture({ id: THREAD_SUPER, title: "Global Superbot" }),
      threadFixture({ id: SUPER_A, title: "Superbot · A" }),
    ];
    expect(
      resolveScopedSuperbotProjectId({
        environmentId: ENV_A,
        projectId: PROJ_A,
        settings: {
          superbotThreadId: THREAD_SUPER,
          voiceRouterThreadId: null,
          superbotThreadIdsByProject: { [PROJ_A]: SUPER_A },
        },
        threads,
      }),
    ).toBe(PROJ_A);
  });

  it("falls back to null when the requested project has no per-project thread but a live legacy global exists", () => {
    const threads = [
      threadFixture({ id: THREAD_SUPER, title: "Global Superbot" }),
      threadFixture({ id: SUPER_A, title: "Superbot · A" }),
    ];
    expect(
      resolveScopedSuperbotProjectId({
        environmentId: ENV_A,
        projectId: PROJ_B,
        settings: {
          superbotThreadId: THREAD_SUPER,
          voiceRouterThreadId: null,
          superbotThreadIdsByProject: { [PROJ_A]: SUPER_A },
        },
        threads,
      }),
    ).toBeNull();
  });

  it("falls back to the first live per-project Superbot when projectId is null and no live global exists", () => {
    const threads = [
      {
        ...threadFixture({ id: THREAD_SUPER, title: "Deleted Global" }),
        deletedAt: "2026-12-01T00:00:00.000Z",
      },
      threadFixture({ id: SUPER_B, title: "Superbot · B" }),
    ];
    expect(
      resolveScopedSuperbotProjectId({
        environmentId: ENV_A,
        projectId: null,
        settings: {
          superbotThreadId: THREAD_SUPER,
          voiceRouterThreadId: null,
          superbotThreadIdsByProject: { [PROJ_A]: SUPER_A, [PROJ_B]: SUPER_B },
        },
        threads,
      }),
    ).toBe(PROJ_B);
  });

  it("preserves per-project isolation when a specific project has neither a per-project nor global Superbot thread", () => {
    const threads = [threadFixture({ id: SUPER_A, title: "Superbot · A" })];
    expect(
      resolveScopedSuperbotProjectId({
        environmentId: ENV_A,
        projectId: PROJ_B,
        settings: {
          superbotThreadId: null,
          voiceRouterThreadId: null,
          superbotThreadIdsByProject: { [PROJ_A]: SUPER_A },
        },
        threads,
      }),
    ).toBe(PROJ_B);
  });
});

describe("resolveProjectIdForSuperbotThread", () => {
  it("resolves the owning projectId for a per-project Superbot thread and null otherwise", () => {
    const PROJ_A = ProjectId.make("project-a");
    const SUPER_A = ThreadId.make("thread-super-a");
    const settings = {
      superbotThreadId: null,
      voiceRouterThreadId: null,
      superbotThreadIdsByProject: { [PROJ_A]: SUPER_A },
    };
    expect(resolveProjectIdForSuperbotThread({ settings, threadId: SUPER_A })).toBe(PROJ_A);
    expect(resolveProjectIdForSuperbotThread({ settings, threadId: THREAD_SUPER })).toBeNull();
    expect(resolveProjectIdForSuperbotThread({ settings: null, threadId: SUPER_A })).toBeNull();
  });
});
