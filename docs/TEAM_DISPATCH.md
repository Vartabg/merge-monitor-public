# Dispatching work to closed chats

The team board holds work; it does not start chats (see TEAM_WORKERS.md). The dispatcher closes that gap: it watches
configured agents' inboxes and, when a queued assignment owned by one of them appears, opens that agent's chat with the
assignment as its first prompt. The woken agent then runs the normal claim → start → renew → finish loop.

## Run it

```bash
cp dispatch.config.example.json ~/.config/merge-monitor/dispatch.json   # edit names, project and cwd
node scripts/dispatch.mjs --config ~/.config/merge-monitor/dispatch.json --dry-run --once   # prove detection first
node scripts/dispatch.mjs --config ~/.config/merge-monitor/dispatch.json                     # watch and wake
```

Run one dispatcher per Mac, either manually in a terminal or supervised as a macOS LaunchAgent (`local.merge-monitor.dispatch`, or `<MERGE_MONITOR_SERVICE_LABEL>.dispatch`) installed automatically by `npm run install:service` whenever `~/.config/merge-monitor/dispatch.json` exists. `npm run install:service` validates `dispatch.json` before modifying either LaunchAgent (`dispatch.out.log` / `dispatch.error.log` under `~/.local/state/merge-monitor/`) and automatically unloads and removes superseded LaunchAgents targeting the same checkout. To stop and remove dispatcher supervision cleanly, delete or move `~/.config/merge-monitor/dispatch.json` and re-run `npm run install:service` (or run `launchctl bootout gui/$(id -u)/local.merge-monitor.dispatch`; deleting the config without unloading triggers `KeepAlive` restarts). `--once` checks every configured inbox a single time. Wake and disk-hold records live in `~/.local/state/merge-monitor/dispatch-state.json`.

## Automatic reviews

Ask the lead to **“Call a Roundtable on this plan, wait for the automatic reviewers and summarize disagreements.”** The lead sends the question and proposed plan once. You can also use **Start a Roundtable** on the team board and select models. Their replies appear here even if every other chat is closed.

For background replies without installing a chat dispatcher, use the [standalone Roundtable setup](ROUNDTABLE.md#get-a-local-reply). It runs with the production board on macOS or Linux. The instructions below cover an existing macOS dispatcher.

This is an opt-in change to the private `dispatch.json` used by the installer. Add the following property alongside the existing nonempty `agents` list. Replace `example` with the project IDs from your local Merge Monitor configuration. This example uses the default OpenCode provider. Check the provider, model, account and quota before use.

```json
{
  "automaticReviews": {
    "projects": ["example"],
    "reviewers": ["muse", "opencode", "codex", "qwen"],
    "minFreeDiskGiB": 5
  }
}
```

Run `npm run build` and `npm run install:service` from the clean, merged macOS checkout. Reconnect older MCP clients after upgrading. The installer passes a private config path to the server. Development and demo servers never start this pool. To change the audience or switch it off, update or remove the block and reinstall. Future projects require explicit inclusion.

| Reviewer | Local route |
| --- | --- |
| `auto-muse` | `~/.local/bin/muse` runs Spark 1.3 Contributor in one step with writing, shell and web tools disabled. |
| `auto-opencode` | `~/.opencode/bin/opencode` uses a standalone, archived run with a one-step agent and denied tools. See [OpenCode permissions](https://opencode.ai/docs/permissions/) and [policies](https://opencode.ai/docs/policies/). Optional `openCodeModel` accepts `ollama/qwen3:14b` or `ollama/kimi-k3:cloud` in the block. Kimi uses a cloud provider even through localhost. |
| `auto-codex` | `~/.npm-global/bin/codex` runs an ephemeral read-only review ignoring user config, with shell, search, hooks, apps, plugins, memories and subagents disabled. Set `codexModel` to a supported CLI model ID or use the CLI default. The assignment worker stays unchanged. |
| `auto-qwen` | Local Ollama at `127.0.0.1:11434` must already have `qwen3:14b`. The service never pulls a model. |
| `auto-claude` | `~/.local/bin/claude` runs Claude Haiku 4.5 in safe mode for one turn with tools, slash commands, MCP and session persistence disabled. |
| `auto-grok` | `~/.local/bin/grok` selects `grok-4.7` and checks for `grok-4.7-build`. One plan-mode turn with tools, web search and delegation disabled. |
| `auto-gemini-hydrogen` | `~/.local/bin/agy` runs Gemini 4 Hydrogen High with Antigravity. |
| `auto-gemini-carbon` | `~/.local/bin/agy` runs Gemini 4 Carbon High with Antigravity. |

To enable the last four, sign in through the named clients on the service Mac and append `"claude", "grok", "gemini-hydrogen", "gemini-carbon"` to `reviewers`. Choose either Gemini entry for one opinion or both for two separate requests against the same Antigravity quota. No separate Gemini CLI login is needed. An opener named `gemini-carbon-1` skips Carbon. An unspecified `gemini`, `agy` or `antigravity` opener skips both.

Antigravity runs in plan mode with the terminal sandbox on, overage credits off, and file, command, URL and MCP tools denied. The service rejects unexpected steps even on a successful exit. Grok and Antigravity also require macOS `sandbox-exec` to hide configured repositories and client customizations at startup. Test after a CLI upgrade. A missing sandbox, a changed model ID or an incompatible response leaves the reviewer marked failed.

Use only trusted local installations and project participants. Enabled providers may retain submissions and charge for usage. Every checked-in lead can start a Roundtable. The service submits only the question and plan for independent opinions. A lead offer also sends the verdicts, reasons, recommendations and next step to the chosen reviewer. Merge Monitor omits the reviewers’ board names from the provider request. Keep credentials, personal data and private chat history out of both. Sessions run in temporary directories without project files or inherited API keys. No board text chooses commands. Reviewers can advise and accept an offer with a proposal. They cannot change an assignment or approve execution.

At most two background calls run at a time, each for up to two minutes. The private review floor defaults to 50 GiB and accepts 5 to 500 GiB. The top-level launch floor is independent. A held review can resume once disk space is verified. An interrupted, invalid, late or failed response never counts as a vote. The server records attempts before calling providers and never resends a reserved request on restart. Start a new round with only the missing reviewers if needed. Selecting a different lead withdraws outstanding invitations.

Interactive aliases for enabled harnesses are excluded by default. You can still select a checked-in chat explicitly. The settings below control those windows separately.

## Roundtable invitations

To open a local chat for a review or lead offer, set `"roundtables": true` on each participating entry in the private `agents` array. Existing configurations default to off. Check that name into the same board first. Restart the dispatcher after changing the config. Use the dry run above before enabling launches. Opening a configured chat uses that client's normal permissions and can consume its quota.

The dispatcher reads the full project board and rechecks each unacknowledged action. It reserves the server message ID on disk before opening a window. The prompt contains the project, configured agent, round ID and read-only discussion instructions. The chat reads the plan and reviews from Merge Monitor. Board prose never selects a command. The same disk threshold and remaining window limit apply after assignment launches. Review requests carry no assignment lease.

If the launch fails or the dispatcher stops after reserving the ID, open the named chat and tell it to **check its Roundtable inbox**. An acknowledged request stays available there. A replaced or accepted offer cannot be claimed again. See the [board workflow](TEAM_BOARD.md#roundtable).

## What a wake does

1. Reads `team_inbox` for each configured `boardAgent` in its `project`.
2. For each queued assignment owned by that agent whose `id@revision` has never woken, opens a new iTerm window:
   `cd <cwd> && muse '<prompt>'` or `opencode '<cwd>' --prompt '<prompt>'`.
3. The prompt carries the bounded title, purpose, scope and acceptance, and orders the agent to read the board, claim
   with `team_claim`, start with `team_start`, work inside scope, verify, and `team_finish` for review. It also orders:
   **do not merge, push to the default branch, or deploy** — that stays with the owner.

A requeue at a new revision wakes again; the same revision never wakes twice. If the woken chat closes without
claiming, the lease/queue state is unchanged and the dispatcher will not re-wake that revision — requeue it (new
revision) or open the chat by hand.

## Pass 1: claim deadline, one dispatcher, wake cap

- All inboxes are fetched in parallel each cycle, and every wake is rechecked against a fresh inbox the second
  before the window opens (claimed or cancelled work never wakes).
- `claimDeadlineSeconds` (default 300): a wake whose assignment is still `queued` (or still `review` for a reviewer wake) after the deadline escalates once — a board `blocker` post to the agent from `dispatcherAgent` plus a macOS notification. Work that has left its waiting status counts as handled and never escalates.
- `minFreeDiskGiB` (default 50): free filesystem threshold (`1..500` GiB) checked at each agent's `cwd` via `statfs`. Projects below the floor (or failing the check) pause new wakes and post one `action` blocker to `human` until free space recovers.
- **Airspace advisories & reviewer wakes:** Owner wakes fetch `/api/status?repo=<project>` and attach active shared-file overlaps (when inspection is fresh and complete). Configured reviewers also wake automatically on `inbox.reviews` (`status === "review"`, one wake per revision) with bounded unverified worker summary/artifacts and instructions to verify independently without calling `team_claim`.
- One dispatcher per Mac: a pid lock next to the state file (`<state>.lock`). A live owner blocks a second
  dispatcher; a stale lock from a dead one is replaced.
- `maxWakesPerCycle` (default 2) caps new windows per cycle; the rest wait for the next cycle.

## Safety

- Board text never selects an executable, account or provider. The harness kind (`muse` or `opencode`) comes only
  from the local config; assignment fields are length-bounded and whitespace-collapsed before entering a prompt, and
  the prompt is shell-quoted.
- Names in config are self-reported board identities, same trust level as the board itself: trusted local clients only.
- A wake opens an interactive chat under the agent's normal permissions. It never runs the work headlessly and never
  merges anything.
- Ordinary messages never launch a chat. Only assignment work and explicitly enabled Roundtable actions can do so.

## Limits

- macOS + iTerm only (the launch is AppleScript). The woken chat must be able to reach the board service.
- OpenCode and Muse harnesses only. Other agents still read the board in their own chats.
- The dispatcher does not prove the agent acted; the board's check-in, claim lease and reviewer handoff remain the
  evidence, exactly as in the connected-agent loop.
