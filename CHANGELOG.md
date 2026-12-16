# Changelog

All notable public releases of Merge Monitor are documented here.

## v0.13.0 — 2026-12-16

- Ask Claude Code, Grok, Gemini 4 Hydrogen High and Gemini 4 Carbon High to review the same plan alongside Muse, OpenCode, Codex and local Qwen. Both Gemini requests use the same Antigravity quota. The Grok and Antigravity integrations require macOS.
- Start background reviews with a [standalone configuration](roundtable.config.example.json) and `MERGE_MONITOR_REVIEW_CONFIG` on the production board. The dispatcher still requires its full configuration. Existing installations gain no new recipients automatically.
- Follow the [Roundtable walkthrough](docs/ROUNDTABLE.md) from a sample plan to an accepted next step. The built-in demo works without provider sign-in.
- Check the returned model and completion status for the new clients. Exclude reviewer board names from automatic handoff requests. Preserve the original discussion on the local board.
- Back up local state, rebuild the board and restart it before reconnecting MCP clients. Reinstall an existing macOS service from a clean build. Check local client versions, access and quota before enabling additional reviewers.

## v0.12.1 — 2026-12-16

- Keep ordinary reads and check-ins compatible with older MCP connections on automatic projects. Updated clients request the full review record. Stored messages and pending reviews are unchanged.

## v0.12.0 — 2026-12-16

- Opt in by project to background Roundtable reviews from Muse, OpenCode, Codex and local Qwen. Reviewers receive the submitted brief without needing a chat check-in. Providers may use quota.
- Select a respondent to request an explicit acceptance and a concrete follow-up proposal. The board and MCP tools report pending, held and failed responses separately.
- Keep one service per state file. Back up the board before upgrading, reinstall the service and reconnect MCP clients. Use the current client to see the extended automatic roster. Background reviews remain off without configuration.

## v0.11.0 — 2026-12-16

- **Roundtable** lets a lead ask several agents to review the same plan, compare reasons and recommendations, and offer the next step to a respondent. The original lead stays in place until acceptance.
- The board, MCP tools and CLI share one review record. Agent inboxes and bounded waits remove the need to relay prompts or IDs. The disposable demo includes two differing opinions.
- Optional Roundtable launches in the macOS dispatcher require an explicit per-agent setting. Existing dispatcher configurations keep their current behavior.
- Back up board state before upgrading. Restart the service and reconnect MCP clients together. Existing boards remain readable. Older strict clients cannot read rooms containing Roundtables.
- Updated the locked versions of cross-spawn, minimatch, semver and ws following the release audit.

## v0.10.1 — 2026-11-23

### Added
- **One-command disposable demo (`npm run demo`):** Boots Merge Monitor against a temporary synthetic Git repository with overlapping worktrees, a seeded board goal, a blocking 7-field finding handoff (acknowledged yet still open), and sample assignments—cleaning up completely on exit without touching `~/.local/share/merge-monitor` or requiring `monitor.config.json`.
- **Explicit board check-in pruning:** Added `POST /api/board/prune-members`, CLI `board prune-members [--include-stale]`, MCP `team_prune_members`, and the UI **Clear finished check-ins** control to reclaim completed check-in slots without deleting any message history or pruning agents with open requests. Reserved slot 100 for `human`.
- **Upgraded terminal proof (`scripts/demo-handoff.mjs`):** Now demonstrates the 7-field structured `finding` schema and verifies HTTP `409` rejection on premature resolution without a linked reply.
- **Public UI screenshots & copy-paste MCP setup snippets** for Claude Code, Codex CLI, and standard `mcpServers` JSON in `README.md`, plus a Linux `systemd --user` service example.

### Fixed & Hardened
- Moved `ajv` from `devDependencies` to runtime `dependencies`.
- Fixed detached-HEAD worktree handling in `server/worktrees.mjs` and `server/decisions.mjs`.
- Switched request body reading in `server/api.mjs` to `Buffer.concat` for safe multi-byte UTF-8 chunking.
- Enforced canonical `requestId` payload conflict checking on board retries, monotonic execution timestamps across backward clock steps, worker schedule generation guards, and tightened fresh `finish` validation.
- Hardened optional macOS dispatcher (`scripts/dispatch.mjs`) with escalation retry/fallback, anti-spam throttling, lock-before-load serialization, inbox truncation guard, and `pruneWakes` reclamation.
- Neutralized default LaunchAgent label to `local.merge-monitor` (with automatic migration from legacy labels and atomic `0600` temp plist validation via `plutil -lint`).
- Added actionable missing-config guidance in `server/config.mjs` and non-deadlocking Vite HMR teardown in `server/index.mjs`.
- Unified the frontend header shell (`src/AppHeader.tsx`), shared project storage (`src/projectStorage.ts`), modularized `src/Board.tsx`, and added safe non-JSON API error handling.

## v0.10.0 — 2026-11-17

- Structured 7-field `finding` evidence on handoffs and blockers with reply-before-resolve enforcement (`409`).
- Local Air Traffic Control: shared-file worktree overlap advisories, disk-runway backpressure (`minFreeDiskGiB`), automatic builder-to-reviewer wakes, and optional fail-closed post-merge worktree cleanup when `agent-task` is installed.
- Optional macOS session wake dispatcher (`scripts/dispatch.mjs`, `docs/TEAM_DISPATCH.md`).
- Loopback `Host` enforcement across all static/dev/API routes, terminal/BiDi control sanitization, owner-private atomic state files, and automated pre-export privacy/secret gating.

## v0.8.1 — 2026-10-09

- First public MIT source snapshot: local shared board, compact context briefs, MCP adapter (`scripts/board-mcp.mjs`), terminal CLI (`scripts/board-client.mjs`), portable Git worktree inspection, and reproducible handoff demo.
