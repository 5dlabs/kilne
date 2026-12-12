import {
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  AuthStandardClientScopes,
  EnvironmentId,
  managedCapabilityDenial,
  type AuthNamedTalkPairedDeviceState,
  type ManagedPolicySummary,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AuthorizedClientsHeaderAction, PairingClientsList } from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");
const serviceId = EnvironmentId.make("service");

const state = vi.hoisted(() => ({
  primaryEnvironmentId: null as string | null,
  policies: new Map<string, unknown>(),
  createPairingCredential: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => state.primaryEnvironmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map(
      [...state.policies].map(([environmentId, managedPolicy]) => [
        environmentId,
        { managedPolicy },
      ]),
    )) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.createPairingCredential) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));

const remoteClientsOff: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: { clients: ["desktop"] },
};

function setup(policies: ReadonlyArray<readonly [EnvironmentId, ManagedPolicySummary]>) {
  state.primaryEnvironmentId = localId;
  state.policies = new Map(policies);
  state.createPairingCredential.mockReset();
  state.createPairingCredential.mockResolvedValue({
    _tag: "Success",
    value: {
      id: "link-1",
      credential: "pairing-cred-1",
      expiresAt: DateTime.makeUnsafe("2026-12-01T00:00:00.000Z"),
    },
  });
}

const renderHeader = (
  environmentId: EnvironmentId,
  options?: {
    readonly canOptInNamedTalk?: boolean;
    readonly delegatableScopes?: ReadonlyArray<(typeof AuthStandardClientScopes)[number]>;
  },
) =>
  render(
    <AuthorizedClientsHeaderAction
      environmentId={environmentId}
      onPairingLinkCreated={() => {}}
      clientSessions={null}
      isRevokingOtherClients={false}
      onRevokeOtherClients={() => {}}
      delegatableScopes={options?.delegatableScopes ?? []}
      canOptInNamedTalk={options?.canOptInNamedTalk ?? false}
    />,
  );

describe("AuthorizedClientsHeaderAction", () => {
  const denial = managedCapabilityDenial(remoteClientsOff, "remoteClients")!;

  it("follows the selected service's policy, not the primary's", async () => {
    setup([[serviceId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("group", { name: denial })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
  });

  it("creates the link when Enter is pressed in the client label field", async () => {
    setup([]);
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        clientSessions={null}
        isRevokingOtherClients={false}
        onRevokeOtherClients={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const label = screen.getByPlaceholder("e.g. Living room iPad");
    await expect.element(label).toHaveFocus();
    await userEvent.keyboard("iPad{Enter}");

    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ label: "iPad" }) }),
    );
  });
});

describe("PairingClientsList", () => {
  const pairingLink = {
    id: "link-1",
    scopes: [...AuthStandardClientScopes],
    subject: "subject",
    createdAt: "2026-01-01T00:00:00.000Z",
    // Far enough out that the row never expires mid-test.
    expiresAt: "2999-01-01T00:00:00.000Z",
  };

  const renderList = (options: { endpointUrl: string | null; shareOpen: boolean }) =>
    render(
      <PairingClientsList
        servedByEnvironment={false}
        endpointUrl={options.endpointUrl}
        endpoints={[]}
        defaultEndpointKey={null}
        isLoading={false}
        pairingLinks={[pairingLink]}
        createdPairingCredentials={new Map([[pairingLink.id, "PAIRCODE"]])}
        sharedPairingLinkId={options.shareOpen ? pairingLink.id : null}
        clientSessions={[]}
        revokingPairingLinkId={null}
        revokingClientSessionId={null}
        onRevokePairingLink={() => {}}
        onRevokeClientSession={() => {}}
        canRevoke
      />,
    );

  it("confirms a copied pairing code on the button", async () => {
    using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await using screen = await renderList({ endpointUrl: null, shareOpen: false });

    await screen.getByRole("button", { name: "Copy code" }).click();

    await expect.element(screen.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(write).toHaveBeenCalledWith("PAIRCODE");
  });

  it("confirms only the button whose value was copied", async () => {
    using _write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await using screen = await renderList({
      endpointUrl: "http://192.168.1.5:3773",
      shareOpen: true,
    });

    await screen.getByRole("button", { name: "Copy link" }).click();

    await expect.element(screen.getByRole("button", { name: "Copied" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Copy code only" })).toBeVisible();
  });

  it("allows local owners to opt in to automatic Named Talk enrollment with chat-only scopes", async () => {
    setup([]);
    await using screen = await renderHeader(localId, {
      canOptInNamedTalk: true,
      delegatableScopes: [...AuthStandardClientScopes, AuthAccessWriteScope],
    });

    await screen.getByRole("button", { name: "Create link" }).click();
    const optInCheckbox = screen.getByRole("checkbox", {
      name: /Allow automatic Named Talk enrollment/,
    });
    await expect.element(optInCheckbox).toBeVisible();
    await expect.element(optInCheckbox).not.toBeChecked();

    await optInCheckbox.click();
    await expect.element(optInCheckbox).toBeChecked();

    const submitButtons = screen.getByRole("button", { name: "Create link" }).elements();
    const dialogSubmit = submitButtons[submitButtons.length - 1] as HTMLButtonElement;
    dialogSubmit.click();

    await vi.waitFor(() =>
      expect(state.createPairingCredential).toHaveBeenCalledWith({
        environmentId: localId,
        input: {
          scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
          namedTalkEnrollment: true,
        },
      }),
    );
  });
  it("passes the chosen HTTPS lifetime from the Create link dialog", async () => {
    setup([]);
    await using screen = await renderHeader(localId, {
      canOptInNamedTalk: true,
      delegatableScopes: [...AuthStandardClientScopes, AuthAccessWriteScope],
    });

    await screen.getByRole("button", { name: "Create link" }).click();
    await expect
      .element(screen.getByRole("combobox", { name: /Temporary HTTPS route/ }))
      .not.toBeInTheDocument();
    await screen.getByRole("checkbox", { name: /Allow automatic Named Talk enrollment/ }).click();
    await screen.getByRole("combobox", { name: /Temporary HTTPS route/ }).selectOptions("120");
    await screen.getByRole("dialog").getByRole("button", { name: "Create link" }).click();

    await vi.waitFor(() =>
      expect(state.createPairingCredential).toHaveBeenCalledWith({
        environmentId: localId,
        input: {
          scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
          namedTalkEnrollment: true,
          temporaryTalkRouteMinutes: 120,
        },
      }),
    );
  });
});

it("shares the generated HTTPS address instead of the saved LAN address", async () => {
  const routeOrigin = "https://fixture-route.trycloudflare.com";
  await using screen = await render(
    <PairingClientsList
      servedByEnvironment
      endpointUrl="http://10.0.0.54:13773"
      endpoints={[]}
      defaultEndpointKey={null}
      isLoading={false}
      pairingLinks={[
        {
          id: "talk-fixture",
          label: "iPhone Talk",
          subject: "one-time-token",
          scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
          createdAt: "2099-01-01T00:00:00Z",
          expiresAt: "2099-01-01T00:05:00Z",
        },
      ]}
      createdPairingCredentials={new Map([["talk-fixture", "fixture-code"]])}
      temporaryTalkRoutesByLink={
        new Map([
          [
            "talk-fixture",
            {
              id: "fixture-route",
              origin: routeOrigin,
              expiresAt: DateTime.makeUnsafe("2099-01-01T01:00:00Z"),
            },
          ],
        ])
      }
      sharedPairingLinkId="talk-fixture"
      clientSessions={[]}
      revokingPairingLinkId={null}
      revokingClientSessionId={null}
      onRevokePairingLink={() => {}}
      onRevokeClientSession={() => {}}
      canRevoke
    />,
  );
  await expect.element(screen.getByText(`${routeOrigin}/pair#token=fixture-code`)).toBeVisible();
  expect(screen.getByText(/10\.0\.0\.54/).query()).toBeNull();
});

describe("PairingClientsList Named Talk owner controls", () => {
  it("renders pending verification code approval/deny controls and active revoke controls", async () => {
    const pendingSessionId = AuthSessionId.make("sess-pending");
    const activeSessionId = AuthSessionId.make("sess-active");
    const onApprove = vi.fn();
    const onRevoke = vi.fn();

    const namedTalkDevices = new Map<string, AuthNamedTalkPairedDeviceState>([
      [
        pendingSessionId,
        {
          sessionId: pendingSessionId,
          status: "pending_approval",
          allowedHost: "mini.example.ts.net",
          ingressMode: "attested-https-proxy",
          pendingEnrollment: {
            enrollmentId: "enroll-pending-1",
            verificationCode: "ABCD-EFGH",
            allowedHost: "mini.example.ts.net",
            ingressMode: "attested-https-proxy",
            createdAt: DateTime.makeUnsafe("2026-12-01T00:00:00.000Z"),
            expiresAt: DateTime.makeUnsafe("2026-12-01T00:10:00.000Z"),
            isKeyRotation: false,
          },
        },
      ],
      [
        activeSessionId,
        {
          sessionId: activeSessionId,
          status: "active",
          allowedHost: "mini.example.ts.net",
          ingressMode: "attested-https-proxy",
          grantExpiresAt: DateTime.makeUnsafe("2026-12-30T00:00:00.000Z"),
        },
      ],
    ]);

    await using screen = await render(
      <PairingClientsList
        servedByEnvironment
        endpointUrl="https://mini.example.ts.net"
        endpoints={[]}
        defaultEndpointKey={null}
        isLoading={false}
        pairingLinks={[]}
        createdPairingCredentials={new Map()}
        sharedPairingLinkId={null}
        clientSessions={[
          {
            sessionId: pendingSessionId,
            subject: "one-time-token",
            method: "bearer-access-token",
            scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
            client: {
              label: "Legacy iPhone",
              deviceType: "mobile",
              os: "iOS",
            },
            issuedAt: "2026-12-01T00:00:00.000Z",
            expiresAt: "2026-12-30T00:00:00.000Z",
            lastConnectedAt: "2026-12-01T00:00:00.000Z",
            connected: true,
            current: false,
          },
          {
            sessionId: activeSessionId,
            subject: "one-time-token",
            method: "bearer-access-token",
            scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
            client: {
              label: "Enrolled iPhone",
              deviceType: "mobile",
              os: "iOS",
            },
            issuedAt: "2026-12-01T00:00:00.000Z",
            expiresAt: "2026-12-30T00:00:00.000Z",
            lastConnectedAt: "2026-12-01T00:00:00.000Z",
            connected: true,
            current: false,
          },
        ]}
        revokingPairingLinkId={null}
        revokingClientSessionId={null}
        onRevokePairingLink={() => {}}
        onRevokeClientSession={() => {}}
        canRevoke
        namedTalkDevicesBySessionId={namedTalkDevices}
        updatingNamedTalkSessionId={null}
        onApproveNamedTalkDevice={onApprove}
        onRevokeNamedTalkDevice={onRevoke}
      />,
    );

    await expect.element(screen.getByText("ABCD-EFGH")).toBeVisible();
    await expect.element(screen.getByText("Named Talk · mini.example.ts.net")).toBeVisible();

    await screen.getByRole("button", { name: "Approve Talk" }).click();
    expect(onApprove).toHaveBeenCalledWith(pendingSessionId, "enroll-pending-1");

    await screen.getByRole("button", { name: "Revoke Talk" }).click();
    expect(onRevoke).toHaveBeenCalledWith(activeSessionId);
  });
});
