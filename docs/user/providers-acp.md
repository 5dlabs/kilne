# ACP providers

Kilne can run any coding agent from the official [ACP Registry](https://agentclientprotocol.com/get-started/registry) or any local ACP-compatible command. Enable built-in providers such as Codex, Claude, Grok Build, OpenCode, Pi, and Antigravity directly in **Settings → Providers**.

Kilne negotiates ACP v2 preview when supported and falls back to ACP v1 automatically. For `claude-agent-acp`, set `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=0` in the instance's environment overrides if you need ACP v1.

## Add an agent

- **From the ACP Registry**: Open **Settings → Providers → Add provider → Show more**, search for an agent compatible with your server, click **Add**, and complete sign-in. Registry agents are third-party code—review an agent's source and license before adding it.
- **Local ACP command**: Under **Show more → Local ACP command**, enter the executable path/name, literal arguments (one per row—no shell expansion; e.g., `dsh` with `--profile` and `acp`), and a display name.

### Hermes and OpenClaw

Choose **Hermes** or **OpenClaw** in **Settings → Providers → Add provider**. Kilne runs `hermes acp` or `openclaw acp` on the selected environment. The executable and its local Gateway must already be configured there (use the absolute executable path if Kilne cannot find it on `PATH`; Hermes also needs its ACP extra installed). If using a wrapper to select a profile or load credentials, point to the wrapper's absolute path and keep `acp` only if the wrapper forwards arguments to the agent CLI.

Hermes receives Kilne's thread-scoped MCP tools through ACP, with additional tools configured from the Gateway profile's `mcp_servers` (`platform_toolsets.acp`). OpenClaw receives an empty session MCP list because its ACP bridge rejects injection; configure OpenClaw tools in the Gateway's `mcp.servers` and restrict access through the agent's tool policy. External OAuth alone does not supply Kilne thread identity—let OpenClaw allocate a session per thread (a fixed `--session` or `--session-label` attaches multiple threads to one conversation). Use **Supervised** in Kilne for the first run and review the local agent's own permissions. See [Hermes ACP](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp), [OpenClaw ACP](https://docs.openclaw.ai/cli/acp), and [OpenClaw per-agent tool policy](https://docs.openclaw.ai/tools/multi-agent-sandbox-tools).

To disconnect, disable the provider under **Settings → Providers** and manage Gateway MCP settings and saved sessions in the Gateway. If a listed model fails when sending a message, check the upstream model account in that same profile.

## Installation and updates

Registry agents run on your Kilne server (including when accessed remotely) and install under `<t3-home>/tools/<agent-id>/<version>/` with SHA-256 verification when provided. Kilne checks for Registry updates in the background and installs them on the next provider refresh. Set **Executable override** to use your own local binary instead.

## Sign in

Open the agent's account section in **Settings → Providers** and click **Sign in** (choose an auth method if multiple are offered).

- **Browser sign-in**: Opens the auth URL on your device while the agent runs on the server.
- **Terminal sign-in**: Runs in an in-app terminal on the server (or uses a response field on mobile).
- **API keys**: Add required variables in the instance's **Environment** settings.

Credentials stay in the agent's own store; changing a shared login stops running threads for that agent on the server while keeping history.

## OpenClaw Gateway credentials

On a macOS environment, open **Settings → Providers → OpenClaw → Gateway credentials** for OpenRouter or Baseten to check Keychain status and enter a key or import from a configured 1Password source into the environment's macOS Keychain. **Not configured in Kilne** means no staged credential exists in Kilne (the Gateway may still have its own configuration). Gateway configuration and verification require a separate cutover—keep any existing Gateway reference until the staged reference is verified.

## OpenClaw Decision catalog

On web or desktop, open **Settings → Providers → OpenClaw → Decision catalog (read-only)**, enter the OpenClaw profile on the selected environment (for example, `t3-subscription`), and choose **Read catalog** (requires provider management permission). This reads metadata only—showing the global `decisionModel` default and published non-chat Decision models (which do not belong in **Custom models**). If `openclaw` on `PATH` is an ACP-only wrapper, start Kilne with `T3CODE_OPENCLAW_CLI` pointing to the official `openclaw` executable.

## Models, commands, and native sessions

- **Models & options**: Reported automatically by the agent in the model picker. Add unlisted model IDs under **Custom models**.
- **Commands & skills**: Agent slash commands appear under **Provider** in `/`; `$`-prefixed commands appear in the `$` skill menu.
- **Native sessions**: When supported by the agent, expand its provider card, choose a project, and select **List sessions** to import existing sessions into Kilne threads.
- **Text generation**: Select an ACP model in **Settings → Threads → Text generation model** to generate titles, commit messages, and PR descriptions.

## Permissions and terminals

Registry agents enforce their own sandbox and approval rules (switchable via their mode picker in model options). When an agent asks for approval, Kilne answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: Shows approval requests in chat.
- **Auto-accept edits**: Auto-approves edits inside the thread's folders; asks for everything else.
- **Auto** and **Full access**: Approves automatically.

File reads and searches never wait for approval. Devin runs commands in Kilne terminals; other agents run their own terminals and report output/exit status.

## Checkpoints

Checkpoint rollback restores workspace files as usual. Because ACP agents cannot rewind their own conversation, the next turn starts a fresh session with the kept conversation history.
