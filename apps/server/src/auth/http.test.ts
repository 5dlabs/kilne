// oxlint-disable-next-line effecttsgo/node-builtin-import -- Test HTTP/attestation helpers.
import * as NodeCrypto from "node:crypto";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Test HTTP client for real loopback peer checks.
import * as NodeHttp from "node:http";
import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  AuthTokenExchangeGrantType,
  AuthEnvironmentBootstrapTokenType,
  AuthAccessTokenType,
  EnvironmentHttpApi,
} from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Etag from "effect/http/Etag";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpRouter from "effect/http/HttpRouter";
import type * as NetAddress from "effect/net/NetAddress";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeDpopKey } from "./dpop.testkit.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as SessionStore from "./SessionStore.ts";
import * as AuthHttp from "./http.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import {
  DEV_NAMED_TALK_INGRESS_ATTESTATION_HEADER,
  devNamedTalkPairedGrantSecretKey,
  PAIRED_NAMED_TALK_SUBJECT,
} from "../voice/NamedLiveKitTalk.ts";

const DEV_TOKEN = "reusable-dev-auth-token-that-is-long-enough";
class AuthTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.auth) {}

const layerConfig = Layer.effect(
  ServerConfig.ServerConfig,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return {
      ...config,
      mode: "web",
      devUrl: new URL("http://127.0.0.1:5173"),
      devAuthToken: Redacted.make(DEV_TOKEN),
    } satisfies ServerConfig.ServerConfig["Service"];
  }),
).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-auth-http-test-" })));

const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provide(SqlitePersistence.layerMemory),
  Layer.provide(ServerSecretStore.layer),
  Layer.provide(ServerEnvironment.layerIdentity),
  Layer.provide(layerConfig),
);
const layerRoutes = HttpApiBuilder.layer(AuthTestApi).pipe(
  Layer.provide(AuthHttp.layer),
  Layer.provide(AuthHttp.layerAuthenticatedAuth),
  Layer.provideMerge(layerEnvironmentAuth),
  Layer.provide(layerConfig),
  Layer.provideMerge(
    HttpPlatform.layer.pipe(
      Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
      Layer.provideMerge(Etag.layerWeak),
    ),
  ),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
);

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const postJson = (path: string, body: unknown, headers?: Readonly<Record<string, string>>) =>
  new Request(`http://127.0.0.1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: encodeJson(body),
  });

it.effect("sets the selected browser session cookies through the HTTP route", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    return yield* Effect.acquireUseRelease(
      Effect.sync(
        () =>
          [
            HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
            HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
          ] as const,
      ),
      ([environmentA, environmentB]) =>
        Effect.promise(async () => {
          const devResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
            requestContext,
          );
          expect(devResponse.status).toBe(200);
          const retiredScopeResponse = await environmentA.handler(
            new Request("http://127.0.0.1/oauth/token", {
              method: "POST",
              body: new URLSearchParams({
                grant_type: AuthTokenExchangeGrantType,
                subject_token: DEV_TOKEN,
                subject_token_type: AuthEnvironmentBootstrapTokenType,
                requested_token_type: AuthAccessTokenType,
                scope: "review:write",
              }),
            }),
            requestContext,
          );
          expect(retiredScopeResponse.status).toBe(400);
          expect(await retiredScopeResponse.json()).toMatchObject({ reason: "invalid_scope" });

          const devCookies = devResponse.headers.getSetCookie();
          const devCookie = devCookies.find((cookie) => cookie.startsWith("t3_dev_session_"));
          expect(devCookie).toContain("HttpOnly");
          expect(devCookie).toContain(`=${DEV_TOKEN};`);
          expect(devCookies).toContainEqual(
            expect.stringMatching(/^t3_session_[^=]*=;.*Max-Age=0/),
          );
          expect(devCookies.filter((cookie) => /;\s*Secure/i.test(cookie))).toEqual([]);
          const httpsResponse = await environmentA.handler(
            postJson(
              "/api/auth/browser-session",
              { credential: DEV_TOKEN },
              { "x-forwarded-proto": "https" },
            ),
            requestContext,
          );
          const httpsCookies = httpsResponse.headers.getSetCookie();
          expect(httpsCookies).toHaveLength(2);
          for (const cookie of httpsCookies) expect(cookie).toMatch(/;\s*Secure/i);
          const devCookieHeader = devCookie?.split(";", 1)[0] ?? "";
          const environmentBSession = await environmentB.handler(
            new Request("http://127.0.0.1/api/auth/session", {
              headers: { cookie: devCookieHeader },
            }),
            requestContext,
          );
          expect(environmentBSession.status).toBe(200);
          expect(await environmentBSession.json()).toMatchObject({ authenticated: true });

          const pairingResponse = await environmentA.handler(
            postJson(
              "/api/auth/pairing-token",
              { scopes: ["orchestration:read"] },
              { cookie: devCookieHeader },
            ),
            requestContext,
          );
          expect(pairingResponse.status).toBe(200);
          // Only a session with a proof key can bind a code to it.
          const unboundKeyResponse = await environmentA.handler(
            postJson(
              "/api/auth/pairing-token",
              { bindToSessionKey: true },
              { cookie: devCookieHeader },
            ),
            requestContext,
          );
          expect(unboundKeyResponse.status).toBe(400);
          expect(await unboundKeyResponse.json()).toMatchObject({ reason: "session_key_required" });
          const pairing = (await pairingResponse.json()) as { credential: string };
          const restrictedResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: pairing.credential }),
            requestContext,
          );
          expect(restrictedResponse.status).toBe(200);
          const restrictedCookies = restrictedResponse.headers.getSetCookie();
          expect(restrictedCookies).toHaveLength(1);
          expect(restrictedCookies[0]).toMatch(/^t3_session_/);
          expect(restrictedCookies[0]).not.toContain("t3_dev_session_");
        }),
      ([environmentA, environmentB]) =>
        Effect.promise(() => Promise.all([environmentA.dispose(), environmentB.dispose()])),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))),
);

// The web handler runs on its own runtime, so proofs need wall-clock time.
it.live("checks token-endpoint DPoP proofs without writing replay state", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const written: Array<string> = [];
    const recordingSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: (name) => Effect.sync(() => void written.push(name)),
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, recordingSecretStore),
    );
    const url = "http://127.0.0.1/oauth/token";
    const key = makeDpopKey();
    const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const tokenRequest = (subjectToken: string, proof: string) =>
      new Request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", dpop: proof },
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: subjectToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
        }),
      });
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
      (environment) =>
        Effect.promise(async () => {
          const unknownToken = await environment.handler(
            tokenRequest("not-a-pairing-token", key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(unknownToken.status).toBe(401);
          expect(await unknownToken.json()).not.toHaveProperty("dpopFailureReason");

          const accepted = await environment.handler(
            tokenRequest(DEV_TOKEN, key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(accepted.status).toBe(200);
          expect(await accepted.json()).toMatchObject({ token_type: "DPoP" });

          const badProof = await environment.handler(
            tokenRequest(DEV_TOKEN, "not-a-proof"),
            requestContext,
          );
          expect(badProof.status).toBe(401);
          expect(badProof.headers.get("www-authenticate")).toBe("DPoP");
          expect(written).toEqual([]);
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))),
);

it.live(
  "restricts POST /api/auth/websocket-ticket/voice-named-talk to verified cloud-connect DPoP owners with read and operate scopes",
  () =>
    Effect.gen(function* () {
      const ownerKey = makeDpopKey();
      const readOnlyKey = makeDpopKey();
      const guestKey = makeDpopKey();

      const sharedStorage = Layer.mergeAll(
        ServerSecretStore.layer,
        SqlitePersistence.layerMemory,
        ManagedPolicy.layerTest(),
        ServerEnvironment.layerIdentity,
      ).pipe(Layer.provideMerge(layerConfig));
      const sharedAuth = EnvironmentAuth.layer.pipe(Layer.provideMerge(sharedStorage));

      yield* Effect.gen(function* () {
        const auth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;
        const secretStore = yield* ServerSecretStore.ServerSecretStore;
        const random = yield* SecureRandom.SecureRandom;
        const routes = HttpApiBuilder.layer(AuthTestApi).pipe(
          Layer.provide(AuthHttp.layer),
          Layer.provide(AuthHttp.layerAuthenticatedAuth),
          Layer.provideMerge(Layer.succeed(EnvironmentAuth.EnvironmentAuth, auth)),
          Layer.provideMerge(Layer.succeed(SessionStore.SessionStore, sessions)),
          Layer.provideMerge(Layer.succeed(ServerSecretStore.ServerSecretStore, secretStore)),
          Layer.provide(layerConfig),
          Layer.provideMerge(
            HttpPlatform.layer.pipe(
              Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
              Layer.provideMerge(Etag.layerWeak),
            ),
          ),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
        );
        const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
          Context.add(ServerSecretStore.ServerSecretStore, secretStore),
        );

        const ownerIssued = yield* sessions.issue({
          subject: EnvironmentAuth.CLOUD_CONNECT_SUBJECT,
          scopes: AuthStandardClientScopes,
          method: "dpop-access-token",
          client: { label: "Owner iPhone", deviceType: "mobile" },
          proofKeyThumbprint: ownerKey.thumbprint,
        });
        const readOnlyIssued = yield* sessions.issue({
          subject: EnvironmentAuth.CLOUD_CONNECT_SUBJECT,
          scopes: [AuthOrchestrationReadScope],
          method: "dpop-access-token",
          client: { label: "Read-only iPhone", deviceType: "mobile" },
          proofKeyThumbprint: readOnlyKey.thumbprint,
        });
        const guestDpopIssued = yield* sessions.issue({
          subject: "one-time-token",
          scopes: AuthStandardClientScopes,
          method: "dpop-access-token",
          client: { label: "Guest DPoP", deviceType: "mobile" },
          proofKeyThumbprint: guestKey.thumbprint,
        });
        const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
        const mintUrl =
          "https://env-owner.connect.t3.codes/api/auth/websocket-ticket/voice-named-talk";

        yield* Effect.acquireUseRelease(
          Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
          (env) =>
            Effect.promise(async () => {
              const cloudHeaders = {
                host: "env-owner.connect.t3.codes",
                "x-forwarded-proto": "https",
              };
              // Positive: verified cloud-connect DPoP owner with read+operate receives a ticket.
              const ownerProof = ownerKey.sign({
                method: "POST",
                url: mintUrl,
                token: ownerIssued.token,
                iat,
              });
              const ownerRes = await env.handler(
                new Request(mintUrl, {
                  method: "POST",
                  headers: {
                    ...cloudHeaders,
                    authorization: `DPoP ${ownerIssued.token}`,
                    dpop: ownerProof,
                  },
                }),
                requestContext,
              );
              expect(ownerRes.status).toBe(200);
              const minted = (await ownerRes.json()) as { ticket?: string; expiresAt?: string };
              expect(typeof minted.ticket).toBe("string");
              expect(minted.ticket?.length).toBeGreaterThan(10);

              // Negative: read-only cloud-connect DPoP session fails with 403 insufficient_scope.
              const readOnlyProof = readOnlyKey.sign({
                method: "POST",
                url: mintUrl,
                token: readOnlyIssued.token,
                iat,
              });
              const readOnlyRes = await env.handler(
                new Request(mintUrl, {
                  method: "POST",
                  headers: {
                    ...cloudHeaders,
                    authorization: `DPoP ${readOnlyIssued.token}`,
                    dpop: readOnlyProof,
                  },
                }),
                requestContext,
              );
              expect(readOnlyRes.status).toBe(403);
              expect(await readOnlyRes.json()).toMatchObject({ code: "insufficient_scope" });

              // Negative: non-owner DPoP principal fails with 403 named_talk_ticket_not_allowed.
              const guestProof = guestKey.sign({
                method: "POST",
                url: mintUrl,
                token: guestDpopIssued.token,
                iat,
              });
              const guestRes = await env.handler(
                new Request(mintUrl, {
                  method: "POST",
                  headers: {
                    ...cloudHeaders,
                    authorization: `DPoP ${guestDpopIssued.token}`,
                    dpop: guestProof,
                  },
                }),
                requestContext,
              );
              expect(guestRes.status).toBe(403);
              expect(await guestRes.json()).toMatchObject({
                code: "operation_forbidden",
                reason: "named_talk_ticket_not_allowed",
              });

              // Negative: non-DPoP dev cookie session fails with 403 named_talk_ticket_not_allowed.
              const devLogin = await env.handler(
                postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
                requestContext,
              );
              const devCookie =
                devLogin.headers
                  .getSetCookie()
                  .find((c) => c.startsWith("t3_dev_session_"))
                  ?.split(";", 1)[0] ?? "";
              const devRes = await env.handler(
                new Request("http://127.0.0.1/api/auth/websocket-ticket/voice-named-talk", {
                  method: "POST",
                  headers: { cookie: devCookie },
                }),
                requestContext,
              );
              expect(devRes.status).toBe(403);
              expect(await devRes.json()).toMatchObject({
                code: "operation_forbidden",
                reason: "named_talk_ticket_not_allowed",
              });
            }),
          (env) => Effect.promise(() => env.dispose()),
        );
      }).pipe(Effect.provide(sharedAuth));
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))),
);

const rawLoopbackPost = (input: {
  readonly port: number;
  readonly path: string;
  readonly headers: Record<string, string>;
}) =>
  new Promise<{
    readonly status: number;
    readonly headers: NodeHttp.IncomingHttpHeaders;
    readonly body: string;
  }>((resolve, reject) => {
    const req = NodeHttp.request(
      {
        host: "127.0.0.1",
        port: input.port,
        method: "POST",
        path: input.path,
        headers: input.headers,
      },
      (res) => {
        const chunks: Array<Buffer> = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });

it.live(
  "enforces explicit device-bound grant, narrow scopes, attested HTTPS ingress, and live DPoP proof for paired POST /api/auth/websocket-ticket/voice-named-talk",
  () =>
    Effect.gen(function* () {
      const phoneKey = makeDpopKey();
      const attackerKey = makeDpopKey();
      const attestationSecret = "paired-http-test-ingress-secret-9876543210";
      const attestationSha256 = NodeCrypto.createHash("sha256")
        .update(attestationSecret)
        .digest("hex");
      const allowedHost = "paired-iphone-direct.trycloudflare.com";
      const mintPath = "/api/auth/websocket-ticket/voice-named-talk";
      const mintUrl = `https://${allowedHost}${mintPath}`;

      const pairedDesktopConfig = Layer.effect(
        ServerConfig.ServerConfig,
        Effect.gen(function* () {
          const base = yield* ServerConfig.ServerConfig;
          return {
            ...base,
            mode: "desktop" as const,
            host: "0.0.0.0",
            devUrl: new URL("http://127.0.0.1:5733"),
            devAuthToken: Redacted.make(DEV_TOKEN),
            tailscaleServeEnabled: false,
          } satisfies ServerConfig.ServerConfig["Service"];
        }),
      ).pipe(
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-paired-http-test-" })),
      );

      const sharedStorage = Layer.mergeAll(
        ManagedPolicy.layerTest(),
        SqlitePersistence.layerMemory,
        ServerSecretStore.layer,
        ServerEnvironment.layerIdentity,
      ).pipe(
        Layer.provideMerge(pairedDesktopConfig),
        Layer.provideMerge(NodeServices.layer),
        Layer.provideMerge(NodePlatformCrypto.layer),
      );
      const sharedAuth = EnvironmentAuth.layer.pipe(Layer.provideMerge(sharedStorage));

      yield* Effect.gen(function* () {
        const auth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;
        const secretStore = yield* ServerSecretStore.ServerSecretStore;
        const config = yield* ServerConfig.ServerConfig;

        const httpLayer = HttpRouter.serve(
          HttpApiBuilder.layer(AuthTestApi).pipe(
            Layer.provide(AuthHttp.layer),
            Layer.provide(AuthHttp.layerAuthenticatedAuth),
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(EnvironmentAuth.EnvironmentAuth, auth),
                Layer.succeed(SessionStore.SessionStore, sessions),
                Layer.succeed(ServerSecretStore.ServerSecretStore, secretStore),
                Layer.succeed(ServerConfig.ServerConfig, config),
                NodeServices.layer,
                NodePlatformCrypto.layer,
              ),
            ),
          ),
          { disableLogger: true },
        ).pipe(
          Layer.provideMerge(NodeHttpServer.layerTest),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
        );

        yield* Effect.gen(function* () {
          const server = yield* HttpServer.HttpServer;
          const port = (server.address as NetAddress.InetAddress).port;

          const pairedNarrow = yield* sessions.issue({
            subject: PAIRED_NAMED_TALK_SUBJECT,
            scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
            method: "bearer-access-token",
            client: { label: "iPhone narrow route", deviceType: "mobile", os: "iOS" },
          });
          const pairedNoGrant = yield* sessions.issue({
            subject: PAIRED_NAMED_TALK_SUBJECT,
            scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
            method: "bearer-access-token",
            client: { label: "Ungranted bearer", deviceType: "mobile", os: "iOS" },
          });
          const pairedBroad = yield* sessions.issue({
            subject: PAIRED_NAMED_TALK_SUBJECT,
            scopes: AuthStandardClientScopes,
            method: "bearer-access-token",
            client: { label: "Broad pairing scope", deviceType: "mobile", os: "iOS" },
          });
          const pairedReadOnly = yield* sessions.issue({
            subject: PAIRED_NAMED_TALK_SUBJECT,
            scopes: [AuthOrchestrationReadScope],
            method: "bearer-access-token",
            client: { label: "Read-only paired", deviceType: "mobile", os: "iOS" },
          });

          const now = yield* DateTime.now;
          const expiresAt = DateTime.formatIso(DateTime.add(now, { hours: 1 }));
          const writeGrant = (
            sessionId: typeof pairedNarrow.sessionId,
            overrides: Record<string, unknown> = {},
          ) =>
            secretStore.set(
              devNamedTalkPairedGrantSecretKey(sessionId),
              new TextEncoder().encode(
                JSON.stringify({
                  version: 1,
                  environmentId: sessions.environmentId,
                  sessionId,
                  proofKeyThumbprint: phoneKey.thumbprint,
                  allowedHost,
                  ingressMode: "attested-https-proxy",
                  ingressAttestationSha256: attestationSha256,
                  expiresAt,
                  ...overrides,
                }),
              ),
            );

          yield* writeGrant(pairedNarrow.sessionId);
          // Even if a grant exists for a broad-scope paired session, broad scopes must still fail closed.
          yield* writeGrant(pairedBroad.sessionId);

          const baseIngressHeaders = {
            host: allowedHost,
            "x-forwarded-proto": "https",
            "cf-visitor": '{"scheme":"https"}',
            "cf-ray": "9a1b2c3d4e5f6789-SJC",
            "cf-connecting-ip": "198.51.100.42",
            [DEV_NAMED_TALK_INGRESS_ATTESTATION_HEADER]: attestationSecret,
          };
          const iat = Math.floor(now.epochMilliseconds / 1_000);

          // 1. Positive: owner-granted narrow-scope paired bearer session + attested HTTPS ingress + live DPoP proof -> 200.
          const validProof = phoneKey.sign({
            method: "POST",
            url: mintUrl,
            token: pairedNarrow.token,
            iat,
          });
          const okRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNarrow.token}`,
                dpop: validProof,
              },
            }),
          );
          expect(okRes.status).toBe(200);
          const okBody = JSON.parse(okRes.body) as { ticket?: string };
          expect(typeof okBody.ticket).toBe("string");
          expect(okBody.ticket?.length).toBeGreaterThan(10);

          // 2. Negative: replaying the exact same POST DPoP proof fails closed (401 replay).
          const replayRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNarrow.token}`,
                dpop: validProof,
              },
            }),
          );
          expect(replayRes.status).toBe(401);
          expect(JSON.parse(replayRes.body)).toMatchObject({
            code: "auth_invalid",
            reason: "invalid_credential",
            dpopFailureReason: "replay",
          });

          // 3. Negative: generic bearer paired session without explicit grant fails closed (403).
          const noGrantRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNoGrant.token}`,
                dpop: phoneKey.sign({
                  method: "POST",
                  url: mintUrl,
                  token: pairedNoGrant.token,
                  iat,
                }),
              },
            }),
          );
          expect(noGrantRes.status).toBe(403);
          expect(JSON.parse(noGrantRes.body)).toMatchObject({
            code: "operation_forbidden",
            reason: "named_talk_ticket_not_allowed",
          });

          // 4. Negative: broad pairing scopes fail closed even with a grant (403).
          const broadRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedBroad.token}`,
                dpop: phoneKey.sign({
                  method: "POST",
                  url: mintUrl,
                  token: pairedBroad.token,
                  iat,
                }),
              },
            }),
          );
          expect(broadRes.status).toBe(403);
          expect(JSON.parse(broadRes.body)).toMatchObject({
            code: "operation_forbidden",
            reason: "named_talk_ticket_not_allowed",
          });

          // 5. Negative: read-only paired session fails closed (403 insufficient_scope).
          const readOnlyRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedReadOnly.token}`,
              },
            }),
          );
          expect(readOnlyRes.status).toBe(403);
          expect(JSON.parse(readOnlyRes.body)).toMatchObject({ code: "insufficient_scope" });

          // 6. Negative: forwarding headers alone without ingress attestation fail closed (403).
          const unattestedHeaders: Record<string, string> = {
            host: allowedHost,
            "x-forwarded-proto": "https",
            "cf-visitor": '{"scheme":"https"}',
            "cf-ray": "9a1b2c3d4e5f6789-SJC",
            "cf-connecting-ip": "198.51.100.42",
            authorization: `Bearer ${pairedNarrow.token}`,
            dpop: phoneKey.sign({
              method: "POST",
              url: mintUrl,
              token: pairedNarrow.token,
              iat,
            }),
          };
          const unattestedRes = yield* Effect.promise(() =>
            rawLoopbackPost({ port, path: mintPath, headers: unattestedHeaders }),
          );
          expect(unattestedRes.status).toBe(403);

          // 7. Negative: missing DPoP proof on granted paired bearer session fails closed (401 + WWW-Authenticate: DPoP).
          const missingDpopRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNarrow.token}`,
              },
            }),
          );
          expect(missingDpopRes.status).toBe(401);
          expect(missingDpopRes.headers["www-authenticate"]).toBe("DPoP");

          // 8. Negative: wrong DPoP key on granted paired bearer session fails closed (401 key_mismatch).
          const wrongKeyRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNarrow.token}`,
                dpop: attackerKey.sign({
                  method: "POST",
                  url: mintUrl,
                  token: pairedNarrow.token,
                  iat,
                }),
              },
            }),
          );
          expect(wrongKeyRes.status).toBe(401);
          expect(JSON.parse(wrongKeyRes.body)).toMatchObject({
            code: "auth_invalid",
            reason: "invalid_credential",
            dpopFailureReason: "key_mismatch",
          });

          // 9. Negative: revoked grant fails closed (403).
          yield* writeGrant(pairedNarrow.sessionId, { revokedAt: DateTime.formatIso(now) });
          const revokedRes = yield* Effect.promise(() =>
            rawLoopbackPost({
              port,
              path: mintPath,
              headers: {
                ...baseIngressHeaders,
                authorization: `Bearer ${pairedNarrow.token}`,
                dpop: phoneKey.sign({
                  method: "POST",
                  url: mintUrl,
                  token: pairedNarrow.token,
                  iat,
                }),
              },
            }),
          );
          expect(revokedRes.status).toBe(403);
        }).pipe(Effect.provide(httpLayer));
      }).pipe(Effect.provide(sharedAuth));
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          layerConfig.pipe(Layer.provide(NodeServices.layer)),
          NodeServices.layer,
          NodePlatformCrypto.layer,
        ),
      ),
    ),
);

it.effect("reports expired and revoked sessions on 401 without revealing unverified tokens", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(
      HttpRouter.serve(layerRoutes, { disableListenLog: true, disableLogger: true }).pipe(
        Layer.provideMerge(layerEnvironmentAuth),
        Layer.provide(ServerSecretStore.layer.pipe(Layer.provide(layerConfig))),
        Layer.provideMerge(NodeHttpServer.layerTest),
      ),
    );
    const serverAuth = Context.get(services, EnvironmentAuth.EnvironmentAuth);
    const client = Context.get(services, HttpClient.HttpClient);

    const expired = yield* serverAuth.issueSession();
    const revoked = yield* serverAuth.issueSession();
    yield* serverAuth.revokeSession(revoked.sessionId);

    const ticket = (authorization: string) =>
      client
        .execute(
          HttpClientRequest.post("/api/auth/websocket-ticket/rpc").pipe(
            HttpClientRequest.setHeader("authorization", authorization),
          ),
        )
        .pipe(
          Effect.flatMap((response) =>
            response.json.pipe(Effect.map((body) => ({ status: response.status, body }))),
          ),
        );

    const revokedReply = yield* ticket(`Bearer ${revoked.token}`);
    expect(revokedReply.status).toBe(401);
    expect(revokedReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_revoked",
    });

    yield* TestClock.adjust("31 days");
    const expiredReply = yield* ticket(`Bearer ${expired.token}`);
    expect(expiredReply.status).toBe(401);
    expect(expiredReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_expired",
    });

    const forgedReply = yield* ticket("Bearer forged.token");
    expect(forgedReply.status).toBe(401);
    expect(forgedReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
    });
    expect(forgedReply.body).not.toHaveProperty("credentialFailureReason");
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))),
);
