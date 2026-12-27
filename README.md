[English](./README.md) | [简体中文](./README.zh-CN.md)

# Agent Forge

[![MIT License](https://img.shields.io/badge/License-MIT-green)](./LICENSE)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6)
![Local-First / SQLite](https://img.shields.io/badge/Local--First-SQLite-003B57)
![Gitea / Codex](https://img.shields.io/badge/Gitea-Codex-609926)

Agent Forge is a local-first AI agent workspace for one developer on macOS. Start with a Todo list, connect selected repositories for issue workflows and Gitea code review, or add Lark Agent for conversations and multi-engine orchestration.

```mermaid
flowchart TD
  W["Web Console (127.0.0.1)"] <-->|HTTP| F["Forge API + Worker"]
  F <-->|State| D[("SQLite · local file")]
  G["Gitea Issues & PRs"] -->|Sync| F
  F <-->|Codex jobs and results| E["Local Agent Engines (Codex / Multi-Engine)"]
  E -->|PRs and reviews| G
  F <-->|Settings and host requests| L["Optional Lark Agent"]
  L <-->|Chats and delegated tasks| E
```

The console and API listen on loopback by default. SQLite stores state in a local file. Forge ships with a Codex worker. The optional [Lark Agent](https://github.com/One-h/lark-agent) runs its own listener, engine catalog and database. Install and start it separately. Sync, model calls and message delivery can send data outside your Mac.

## Start the console

Use Git, Node.js 24.x and npm 10 or later. For Codex jobs, install a CLI that supports `codex app-server` and check `codex login status`. If you use nvm, run `nvm install` or `nvm use` inside the clone before installing dependencies.

```bash
git clone https://github.com/One-h/agent-forge.git
cd agent-forge
npm ci
npm run migrate
npm run dev
```

1. Open `http://127.0.0.1:4732/settings`. Save your workspace root and check diagnostics. Skip Gitea setup to use `/todos` on its own.
2. Check `http://127.0.0.1:4731/api/health` for API and sync configuration status. One `npm run dev` starts the API, web UI and Codex companion at `http://127.0.0.1:4734/todos`. If ports are occupied, identify the owners before reusing an existing Forge service.
3. For a dedicated Codex window, use `npm run forge:open` (alias `npm run codex:open`). It checks the combined tmux service and can start it when the session and ports are free. See the [companion guide](./apps/codex-companion/README.md) for loopback CDP attachment and profile settings.

## Work with Gitea

In **System → Settings → Connections & repositories**, enter your Gitea URL and username, configure credentials, select repositories and sync. The first URL is used for the API. Additional URLs help match Git remotes. Tokens saved here go to macOS Keychain. Check the sync interval and optional automatic review of incoming review requests before leaving this page.

- **Issues** (`/issues`). Enable issue repair under Automation. Start triage, inspect the plan, approve it when prompted and start implementation. Codex runs from your workspace root with its `AGENTS.md`, skills and worktree helpers. Concurrent repairs can use separate branches and worktrees in the same repository. Codex can create a PR using a submission skill or configured tools and return its URL in structured output.
- **Pull requests** (`/pulls`). A `review_only` job posts a review on the existing PR without creating a branch or PR. The [review prompt](./prompts/pr-review-job.md) calls for a full first review. On follow-up, check previous blockers first, use a valid previous-head-to-current-head diff and inspect related code for concrete risks. Fall back to the full diff if prior coverage is unreliable.
- **Runs** (`/runs`). Check job events, verification evidence and the posted comment. If a review returns `409`, check for an active run, a duplicate head or a missing head SHA. Sync again if the SHA is missing.

### Calling PR review from Lark Agent

For the authenticated host capability `forge.gitea.review-pr`, set `input.issueId` to the positive **Forge local ID** of the synced PR. Match the repository and PR in `GET /api/pulls?scope=all` and copy the row's `id`. A Gitea PR number can point to a different local record. A missing local record returns `404`. Sync and look it up again, or use `tea-pr-review` directly for a standalone PR.

For retries, supply a UUID in `x-lark-request-id` on the original host request. Read `GET /api/lark-agent/requests/:requestId` after `202`. The same ID and input retrieve the receipt without replaying the action. Changing capability or input returns `409`. Investigate `unknown` before retrying. A finished receipt for starting a job only confirms the host response. Check the job separately.

## Connect Lark Agent (optional)

Follow the [full installation guide](./docs/INSTALL.md#full-suite) or [AI setup guide](./docs/AI-BOOTSTRAP.md). The two projects run independently and communicate over authenticated loopback HTTP.

1. Clone the projects side by side and install dependencies separately. Sign in to Codex and `lark-cli`. Configure your own Feishu app, bot availability, message events and card callbacks.
2. Generate separate runtime and host tokens outside Git. Start the Agent in `shadow` mode on port `4780`, then start Forge. Forge reads the sibling `lark-agent/data/runtime.env` automatically. For another layout, point `AGENT_FORGE_RUNTIME_ENV` at the absolute file path.
3. Check the approver, listener, reply switches and model in Settings. Restart the Agent in `active` mode and verify a private reply, a group mention and an approval callback with authorized participants.

## Choose an engine and model

| Scope | Where to configure it | Behavior |
| --- | --- | --- |
| Forge background jobs | `FORGE_BACKGROUND_ENGINE`, `CODEX_MODEL` | The [adapter registry](./apps/api/src/executionAdapter.ts) ships with `codex` only. Register an adapter in code before selecting another ID. The default model is `gpt-6.1-terra`. `MAX_CONCURRENT_CODEX_JOBS` defaults to 3. |
| Lark defaults | Settings → Lark → Models | Probe registered CLIs and compare availability, images, MCP, steering, sandbox and structured output. Pick an engine and optional model for `conversation`, `approvalReviewer` and, when offered, `personEvolution`. The last two require structured output. |
| Lark Codex settings | Models and Approvals | Set the conversation model and reasoning effort, and choose a separate auto-approval model. Forge falls back to `LARK_CODEX_MODEL`, then `CODEX_MODEL`, then `gpt-6.1-terra` for chats. Its approval model fallback is `gpt-6.1-sol`. Check availability in your installation. |
| Chat or topic | `/lark-messages` → chat settings or message details → topic settings | Chats inherit global defaults unless overridden. Clear the chat’s Codex model to remove its Codex override. A topic can inherit its group or use its own selection. Check the effective engine and model after saving. |

To probe from the local API, use `GET /api/lark/engines?probe=1`. Forge reads back the Agent catalog after saving global defaults via `PUT /api/lark/engines/defaults`. For Codex conversation and approval roles, it also tries to cache the confirmed model IDs locally. Saving a Codex model refreshes the catalog panel. Changes apply to future turns. If `/v1/engines` returns `404`, use the Codex controls or upgrade the Agent. If a save is unconfirmed, refresh and check the Agent before trying again.

## Manage Lark conversations and approvals

- **Groups** (`/lark-managed-chats`). Create a private group with the connected bot and optionally choose an engine, model and persona. If creation is uncertain, refresh or retry the original request. Under Settings → Lark → Groups, configure native topic conversations, spontaneous replies and owner mention assistance.
- **Replies**. For groups following the global policy, spontaneous replies require the switch and an exact group ID on the allowlist. Set probability and cooldown separately. Direct mentions and private messages are unaffected. In chat settings, preview or reset the persona for the next turn. This preserves history and trust settings. Codex can reuse a thread within a trust scope and combine follow-up messages in one turn. Resetting a Codex session starts a new thread on the next message and keeps the old thread.
- **Personal inbox** (`/personal-inbox`). Configure the owner and bot allowlist under Settings → Lark → Groups. Review private drafts, edit and confirm a bot reply or dismiss it. Group privacy review (`/group-privacy`) is separately opt-in. Its [directory allowlist](./docs/INSTALL.md#61-选择助手可研究的公司资料目录) starts empty. Selecting directories leaves the switch unchanged.
- **Approvals**. In Settings → Lark → Approvals, edit or restore the auto-approval prompt, configure history matching and control approval notifications independently of automatic approval. Inspect decisions in `/approvals`. Matching a data source grants no access by itself.

### People and group digests

With a compatible Agent, use `personEntityEnabled` in **Settings → Lark → Dispatch & replies** or **People** (`/lark-persons`). It defaults off, takes effect without a restart and preserves existing profiles when disabled. Review profiles and lock fields against automatic updates. Before starting automatic group digests, choose all groups with exclusions or an explicit allowlist, then set the batch threshold and idle interval. Check the scope with participants first.

### Delegated tasks and artifacts

In **Dispatch & replies**, check whether the Agent loaded orchestration. Choose the deployment allowlist or global dispatch for groups and private chats. Set concurrency to 1–32 globally and 1–16 per engine, at most the global limit. Adjust interim replies separately. Unavailable controls need support from the connected Agent.

Open the read-only `/lark-tasks` view to trace a source message through execution, review and delivery. Download frozen files from the result. For integration troubleshooting, the [local proxy](./apps/api/src/routes/issues.ts) uses `GET /api/lark/orchestration-tasks/:taskId/results/:resultId/files/:artifactId`. Task and result IDs are UUIDs. The artifact ID is a positive integer.

For `502`, check the upstream response. The proxy rejects redirects, `Content-Encoding`, missing or invalid `Content-Length` and sizes over **25 MiB** (25 × 1024 × 1024 bytes). `Content-Disposition` must specify an attachment with a safe quoted ASCII filename. An optional RFC 5987 `filename*=UTF-8''…` must decode to a permitted name and extension, such as `.pdf`, `.xlsx` or `.zip`. Files are served as `application/octet-stream` with `nosniff`.

### Todos and stickers

Lark-created todos support priority, tags, automatic due dates, reminders and completion callbacks to the source chat. The execution approver is the default recipient. Tune reminders with `TODO_REMINDER_TIME_ZONE`, `TODO_DIGEST_HOUR`, `TODO_REMINDER_START_HOUR`, `TODO_REMINDER_END_HOUR` and `TODO_REMINDER_POLL_INTERVAL_MS`.

Batch upload authorized media in `/stickers` and configure MCP-based sticker selection. To validate and add one image through the local API, use `npm run stickers:add -- --url <image-url> --name <name> --description <usage> --tags <tag1,tag2>`. Replace the URL option with `--file <absolute-path>` for a local image.

## Permissions and local data

- The UI submits structured job parameters. Repair and review jobs can run with full local permissions. Trust the repositories, workspace instructions and tools you enable. Keep the API on loopback.
- Lark execution starts read-only. Enabling high-permission execution trusts the execution approver by default and any additional trusted senders. They can exercise the operator's local permissions, including file changes and Git writes. The optional owner fast path can skip approval for qualifying private requests to message a single internal contact. Review the policy before enabling it.
- Production actions require an explicit request and the configured approval policy. Deployment also needs your credentials and a [local adapter](./docs/DEPLOYMENT-ADAPTER.md). Check verification evidence separately from command execution.
- Forge stores settings, synced records, jobs, events and setup locks in `apps/api/data/autofix.sqlite`. Job artifacts default to `data/tasks/`. The full suite keeps Agent data in `lark-agent/data/lark-agent.sqlite` and media in `lark-agent/data/stickers/`. Back up each service separately with a consistent SQLite backup.
- Settings exports configuration, repository choices, todos and audit history. Exports exclude tokens, Lark login state, Agent-only controls, task artifacts and synced issue/PR content. On upgrade, check Settings after the one-time import of non-sensitive legacy `.env` values before removing the old file.

## Test and maintain

Run `npm run typecheck` and `npm test` from the repository root. For API tests alone, use `npm --workspace apps/api test`. The runner creates and removes a temporary SQLite database. Never run API test files directly or override `DATABASE_PATH` for tests.

[Install](./docs/INSTALL.md) · [Troubleshooting](./docs/TROUBLESHOOTING.md) · [Uninstall](./docs/UNINSTALL.md) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md) · [MIT license](./LICENSE)
