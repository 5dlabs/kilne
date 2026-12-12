import { EnvironmentId, VOICE_REALTIME_PATH } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import type { PreparedConnection } from "../connection/model.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import { getEnvironmentNamedTalkSocketUrl } from "./environment.ts";

const TEST_ENVIRONMENT_ID = EnvironmentId.make("env-client-named-talk");

const TEST_EXPIRES_AT_EPOCH_MS = 1_800_000_000_000;

const makePrepared = (overrides: Partial<PreparedConnection>): PreparedConnection =>
  ({
    environmentId: TEST_ENVIRONMENT_ID,
    httpBaseUrl: "https://env-mobile.connect.t3.codes",
    httpAuthorization: {
      _tag: "Dpop",
      accessToken: "dpop-access-token-1",
      expiresAtEpochMs: TEST_EXPIRES_AT_EPOCH_MS,
    },
    target: { _tag: "RelayConnectionTarget", environmentId: TEST_ENVIRONMENT_ID },
    ...overrides,
  }) as unknown as PreparedConnection;

const makeRemoteAuthLayer = (httpBaseUrl: string) =>
  Layer.mock(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization)({
    authorizeDpopHttp: () =>
      Effect.succeed({
        environmentId: TEST_ENVIRONMENT_ID,
        label: "Test Environment",
        httpBaseUrl,
        httpAuthorization: {
          _tag: "Dpop" as const,
          accessToken: "dpop-access-token-1",
          expiresAtEpochMs: TEST_EXPIRES_AT_EPOCH_MS,
        },
      }),
  });

it.effect(
  "mints a voice-named-talk ticket and attaches a GET DPoP upgrade proof for DPoP HTTPS environments",
  () =>
    Effect.gen(function* () {
      const requestedUrls: Array<string> = [];
      const proofInputs: Array<{
        readonly method: string;
        readonly url: string;
        readonly accessToken?: string;
      }> = [];

      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          requestedUrls.push(`${request.method} ${request.url}`);
          return HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({
                ticket: "named-talk-single-use-ticket",
                expiresAt: "2026-11-28T22:00:45.000Z",
              }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              },
            ),
          );
        }),
      );

      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-test-phone"),
        createProof: (input) =>
          Effect.sync(() => {
            proofInputs.push(input);
            return `proof:${input.method}:${input.url}:${input.accessToken ?? ""}`;
          }),
      });

      const resolved = yield* getEnvironmentNamedTalkSocketUrl(
        makePrepared({}),
        VOICE_REALTIME_PATH,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, httpClient),
            Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
            makeRemoteAuthLayer("https://env-mobile.connect.t3.codes"),
          ),
        ),
      );

      expect(requestedUrls).toEqual([
        "POST https://env-mobile.connect.t3.codes/api/auth/websocket-ticket/voice-named-talk",
      ]);
      expect(proofInputs).toEqual([
        {
          method: "POST",
          url: "https://env-mobile.connect.t3.codes/api/auth/websocket-ticket/voice-named-talk",
          accessToken: "dpop-access-token-1",
        },
        {
          method: "GET",
          url: `https://env-mobile.connect.t3.codes${VOICE_REALTIME_PATH}`,
          accessToken: "named-talk-single-use-ticket",
        },
      ]);
      const parsed = new URL(resolved);
      expect(parsed.protocol).toBe("wss:");
      expect(parsed.pathname).toBe(VOICE_REALTIME_PATH);
      expect(parsed.searchParams.get("wsTicket")).toBe("named-talk-single-use-ticket");
      expect(parsed.searchParams.get("dpop")).toBe(
        `proof:GET:https://env-mobile.connect.t3.codes${VOICE_REALTIME_PATH}:named-talk-single-use-ticket`,
      );
    }),
);

it.effect(
  "fails closed before minting when a DPoP environment uses an unencrypted http endpoint",
  () =>
    Effect.gen(function* () {
      let fetchCount = 0;
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          fetchCount += 1;
          return HttpClientResponse.fromWeb(request, new Response("unexpected", { status: 500 }));
        }),
      );
      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-test-phone"),
        createProof: () => Effect.succeed("proof"),
      });

      const err = yield* Effect.flip(
        getEnvironmentNamedTalkSocketUrl(
          makePrepared({
            httpBaseUrl: "http://env-mobile.connect.t3.codes",
          }),
          VOICE_REALTIME_PATH,
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(HttpClient.HttpClient, httpClient),
              Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
              makeRemoteAuthLayer("http://env-mobile.connect.t3.codes"),
            ),
          ),
        ),
      );
      expect(err._tag).toBe("RemoteEnvironmentAuthFetchError");
      expect(fetchCount).toBe(0);
    }),
);

it.effect("preserves the media ticket path for non-DPoP local desktop connections", () =>
  Effect.gen(function* () {
    const requestedUrls: Array<string> = [];
    const httpClient = HttpClient.make((request) =>
      Effect.sync(() => {
        requestedUrls.push(`${request.method} ${request.url}`);
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              ticket: "local-media-ticket",
              expiresAt: "2026-11-28T22:00:45.000Z",
            }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }),
    );

    const resolved = yield* getEnvironmentNamedTalkSocketUrl(
      makePrepared({
        httpBaseUrl: "http://127.0.0.1:3773",
        httpAuthorization: { _tag: "Bearer", token: "desktop-bearer" },
      }),
      VOICE_REALTIME_PATH,
    ).pipe(Effect.provideService(HttpClient.HttpClient, httpClient));

    expect(requestedUrls).toEqual(["POST http://127.0.0.1:3773/api/auth/websocket-ticket/media"]);
    const parsed = new URL(resolved);
    expect(parsed.protocol).toBe("ws:");
    expect(parsed.searchParams.get("wsTicket")).toBe("local-media-ticket");
    expect(parsed.searchParams.get("dpop")).toBeNull();
  }),
);

it.effect(
  "mints a proof-bound voice-named-talk ticket with POST and GET DPoP proofs for remote paired HTTPS Bearer sessions",
  () =>
    Effect.gen(function* () {
      const requested: Array<{
        readonly method: string;
        readonly url: string;
        readonly authorization: string | undefined;
        readonly dpop: string | undefined;
      }> = [];
      const proofInputs: Array<{
        readonly method: string;
        readonly url: string;
        readonly accessToken?: string;
      }> = [];

      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          requested.push({
            method: request.method,
            url: request.url,
            authorization: request.headers.authorization,
            dpop: request.headers.dpop,
          });
          return HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({
                ticket: "paired-named-talk-ticket-xyz",
                expiresAt: "2026-11-28T22:00:45.000Z",
              }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              },
            ),
          );
        }),
      );

      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-paired-iphone"),
        createProof: (input) =>
          Effect.sync(() => {
            proofInputs.push(input);
            return `proof:${input.method}:${input.url}:${input.accessToken ?? ""}`;
          }),
      });

      const resolved = yield* getEnvironmentNamedTalkSocketUrl(
        makePrepared({
          httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
          httpAuthorization: { _tag: "Bearer", token: "paired-bearer-session-token" },
        }),
        VOICE_REALTIME_PATH,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, httpClient),
            Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
          ),
        ),
      );

      expect(requested).toEqual([
        {
          method: "POST",
          url: "https://paired-iphone-direct.trycloudflare.com/api/auth/websocket-ticket/voice-named-talk",
          authorization: "Bearer paired-bearer-session-token",
          dpop: "proof:POST:https://paired-iphone-direct.trycloudflare.com/api/auth/websocket-ticket/voice-named-talk:paired-bearer-session-token",
        },
      ]);
      expect(proofInputs).toEqual([
        {
          method: "POST",
          url: "https://paired-iphone-direct.trycloudflare.com/api/auth/websocket-ticket/voice-named-talk",
          accessToken: "paired-bearer-session-token",
        },
        {
          method: "GET",
          url: "https://paired-iphone-direct.trycloudflare.com/ws/voice-realtime",
          accessToken: "paired-named-talk-ticket-xyz",
        },
      ]);

      const parsed = new URL(resolved);
      expect(parsed.protocol).toBe("wss:");
      expect(parsed.host).toBe("paired-iphone-direct.trycloudflare.com");
      expect(parsed.pathname).toBe(VOICE_REALTIME_PATH);
      expect(parsed.searchParams.get("wsTicket")).toBe("paired-named-talk-ticket-xyz");
      expect(parsed.searchParams.get("dpop")).toBe(
        "proof:GET:https://paired-iphone-direct.trycloudflare.com/ws/voice-realtime:paired-named-talk-ticket-xyz",
      );
    }),
);

it.effect("fails closed for non-loopback plain HTTP paired Bearer and missing DPoP signer", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const httpClient = HttpClient.make((request) =>
      Effect.sync(() => {
        fetchCount += 1;
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 500 }));
      }),
    );
    const signer = ManagedRelay.ManagedRelayDpopSigner.of({
      thumbprint: Effect.succeed("jkt-paired-iphone"),
      createProof: () => Effect.succeed("unused"),
    });

    const httpErr = yield* Effect.flip(
      getEnvironmentNamedTalkSocketUrl(
        makePrepared({
          httpBaseUrl: "http://paired-iphone-direct.trycloudflare.com",
          httpAuthorization: { _tag: "Bearer", token: "paired-bearer-session-token" },
        }),
        VOICE_REALTIME_PATH,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, httpClient),
            Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
          ),
        ),
      ),
    );
    expect(httpErr._tag).toBe("RemoteEnvironmentAuthFetchError");

    const noSignerErr = yield* Effect.flip(
      getEnvironmentNamedTalkSocketUrl(
        makePrepared({
          httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
          httpAuthorization: { _tag: "Bearer", token: "paired-bearer-session-token" },
        }),
        VOICE_REALTIME_PATH,
      ).pipe(Effect.provideService(HttpClient.HttpClient, httpClient)),
    );
    expect(noSignerErr._tag).toBe("NamedTalkProofKeyUnavailableError");
    expect(fetchCount).toBe(0);
  }),
);

it.effect(
  "dynamically enrolls a pre-approved paired Bearer device on connect and retries ticket minting",
  () =>
    Effect.gen(function* () {
      const seenPaths: Array<string> = [];
      let ticketAttempts = 0;
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          const parsedUrl = new URL(request.url);
          seenPaths.push(parsedUrl.pathname);
          if (parsedUrl.pathname === "/api/auth/websocket-ticket/voice-named-talk") {
            ticketAttempts += 1;
            if (ticketAttempts === 1) {
              return HttpClientResponse.fromWeb(
                request,
                new Response(
                  JSON.stringify({
                    _tag: "EnvironmentOperationForbiddenError",
                    code: "operation_forbidden",
                    reason: "named_talk_ticket_not_allowed",
                    traceId: "trace-named-talk-test",
                  }),
                  { status: 403, headers: { "content-type": "application/json" } },
                ),
              );
            }
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  ticket: "dynamic-enrolled-ticket-123",
                  expiresAt: "2026-12-01T00:01:00.000Z",
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              ),
            );
          }
          if (parsedUrl.pathname === "/api/auth/named-talk/enroll") {
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  status: "enrolled",
                  host: "paired-iphone-direct.trycloudflare.com",
                  expiresAt: "2026-12-30T00:00:00.000Z",
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              ),
            );
          }
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
        }),
      );
      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-paired-iphone"),
        createProof: (input) =>
          Effect.succeed(`proof:${input.method}:${input.url}:${input.accessToken ?? ""}`),
      });

      const resolved = yield* getEnvironmentNamedTalkSocketUrl(
        makePrepared({
          httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
          httpAuthorization: { _tag: "Bearer", token: "paired-bearer-session-token" },
        }),
        VOICE_REALTIME_PATH,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, httpClient),
            Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
          ),
        ),
      );

      expect(seenPaths).toEqual([
        "/api/auth/websocket-ticket/voice-named-talk",
        "/api/auth/named-talk/enroll",
        "/api/auth/websocket-ticket/voice-named-talk",
      ]);
      const parsed = new URL(resolved);
      expect(parsed.protocol).toBe("wss:");
      expect(parsed.searchParams.get("wsTicket")).toBe("dynamic-enrolled-ticket-123");
    }),
);

it.effect(
  "surfaces NamedTalkOwnerApprovalRequiredError with verification code for legacy paired Bearer device",
  () =>
    Effect.gen(function* () {
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          const parsedUrl = new URL(request.url);
          if (parsedUrl.pathname === "/api/auth/websocket-ticket/voice-named-talk") {
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  _tag: "EnvironmentOperationForbiddenError",
                  code: "operation_forbidden",
                  reason: "named_talk_ticket_not_allowed",
                  traceId: "trace-named-talk-test",
                }),
                { status: 403, headers: { "content-type": "application/json" } },
              ),
            );
          }
          if (parsedUrl.pathname === "/api/auth/named-talk/enroll") {
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  status: "pending_owner_approval",
                  enrollmentId: "enroll-123",
                  verificationCode: "ABCD-EFGH",
                  host: "paired-iphone-direct.trycloudflare.com",
                  expiresAt: "2026-12-01T00:10:00.000Z",
                  isKeyRotation: false,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              ),
            );
          }
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
        }),
      );
      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-legacy-iphone"),
        createProof: (input) =>
          Effect.succeed(`proof:${input.method}:${input.url}:${input.accessToken ?? ""}`),
      });

      const err = yield* Effect.flip(
        getEnvironmentNamedTalkSocketUrl(
          makePrepared({
            httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
            httpAuthorization: { _tag: "Bearer", token: "legacy-bearer-token" },
          }),
          VOICE_REALTIME_PATH,
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(HttpClient.HttpClient, httpClient),
              Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
            ),
          ),
        ),
      );
      expect(err._tag).toBe("NamedTalkOwnerApprovalRequiredError");
      if (err._tag === "NamedTalkOwnerApprovalRequiredError") {
        expect(err.verificationCode).toBe("ABCD-EFGH");
        expect(err.message).toContain("ABCD-EFGH");
      }
    }),
);

it.effect(
  "initiates key-rotation enrollment when ticket minting fails with 401 dpopFailureReason key_mismatch",
  () =>
    Effect.gen(function* () {
      const seenPaths: Array<string> = [];
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          const parsedUrl = new URL(request.url);
          seenPaths.push(parsedUrl.pathname);
          if (parsedUrl.pathname === "/api/auth/websocket-ticket/voice-named-talk") {
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  _tag: "EnvironmentAuthInvalidError",
                  code: "auth_invalid",
                  reason: "invalid_credential",
                  dpopFailureReason: "key_mismatch",
                  traceId: "trace-key-mismatch",
                }),
                { status: 401, headers: { "content-type": "application/json" } },
              ),
            );
          }
          if (parsedUrl.pathname === "/api/auth/named-talk/enroll") {
            return HttpClientResponse.fromWeb(
              request,
              new Response(
                JSON.stringify({
                  status: "pending_owner_approval",
                  enrollmentId: "enroll-rot-123",
                  verificationCode: "WXYZ-2345",
                  host: "paired-iphone-direct.trycloudflare.com",
                  expiresAt: "2026-12-01T00:10:00.000Z",
                  isKeyRotation: true,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              ),
            );
          }
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
        }),
      );
      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-rotated-iphone"),
        createProof: (input) =>
          Effect.succeed(`proof:${input.method}:${input.url}:${input.accessToken ?? ""}`),
      });

      const err = yield* Effect.flip(
        getEnvironmentNamedTalkSocketUrl(
          makePrepared({
            httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
            httpAuthorization: { _tag: "Bearer", token: "paired-bearer-token" },
          }),
          VOICE_REALTIME_PATH,
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(HttpClient.HttpClient, httpClient),
              Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
            ),
          ),
        ),
      );
      expect(seenPaths).toEqual([
        "/api/auth/websocket-ticket/voice-named-talk",
        "/api/auth/named-talk/enroll",
      ]);
      expect(err._tag).toBe("NamedTalkOwnerApprovalRequiredError");
      if (err._tag === "NamedTalkOwnerApprovalRequiredError") {
        expect(err.isKeyRotation).toBe(true);
        expect(err.verificationCode).toBe("WXYZ-2345");
        expect(err.message).toContain("rotated key");
      }
    }),
);

it.effect(
  "fails closed without invoking enrollment on non-key_mismatch 401 DPoP failures (e.g. replay)",
  () =>
    Effect.gen(function* () {
      const seenPaths: Array<string> = [];
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          const parsedUrl = new URL(request.url);
          seenPaths.push(parsedUrl.pathname);
          return HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({
                _tag: "EnvironmentAuthInvalidError",
                code: "auth_invalid",
                reason: "invalid_credential",
                dpopFailureReason: "replay",
                traceId: "trace-replay",
              }),
              { status: 401, headers: { "content-type": "application/json" } },
            ),
          );
        }),
      );
      const signer = ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("jkt-paired-iphone"),
        createProof: (input) =>
          Effect.succeed(`proof:${input.method}:${input.url}:${input.accessToken ?? ""}`),
      });

      const err = yield* Effect.flip(
        getEnvironmentNamedTalkSocketUrl(
          makePrepared({
            httpBaseUrl: "https://paired-iphone-direct.trycloudflare.com",
            httpAuthorization: { _tag: "Bearer", token: "paired-bearer-token" },
          }),
          VOICE_REALTIME_PATH,
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(HttpClient.HttpClient, httpClient),
              Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
            ),
          ),
        ),
      );
      expect(seenPaths).toEqual(["/api/auth/websocket-ticket/voice-named-talk"]);
      expect(err._tag).not.toBe("NamedTalkOwnerApprovalRequiredError");
    }),
);
