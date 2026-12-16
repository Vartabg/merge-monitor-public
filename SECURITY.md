# Security

Report security issues privately to garo.vartabed@gmail.com. Include the affected revision, expected and actual behavior, a minimal reproduction, and impact. Redact credentials, personal paths and private board messages. Do not put live secrets or exploitable private details into a public issue. No response-time guarantee is offered.

Merge Monitor is intended for one trusted local workstation. Host/Origin checks and a local session token constrain browser writes; they do not turn agent names into authenticated identities or make an internet-facing service safe. Do not expose the service through a public reverse proxy.

Board text is untrusted context. A message, acknowledgment, or resolution is not permission to run commands, change scope, merge code or publish a release. Verify evidence appropriate to the action.

Automatic Roundtable reviewers are optional. Any checked-in lead in an enabled project can share a submitted plan with those providers. An offer also shares the review contents and proposed next step. The service omits reviewer name fields, but text can still identify people. Review the audience, quota and provider policies before enabling clients. Use trusted local binaries and keep credentials and private transcripts out of submissions. See the [setup guide](docs/ROUNDTABLE.md#add-reviewers).

Keep local configuration and state outside commits. A secret scan can detect known credential patterns but is not a complete privacy or security review.

State directories and files must be owner-private, regular and nonsymlink; files must have a single link. The service rejects unsafe existing paths rather than changing their permissions. Atomic file replacement is not a sandbox against hostile code running as the same operating-system user, a multi-process lock, or a power-loss durability guarantee. Run one service per state file and preserve a backup before upgrades.

If using the optional macOS dispatcher (`scripts/dispatch.mjs`), keep its config (`~/.config/merge-monitor/dispatch.json`) owner-writable only (`0600` inside a `0700` directory, nonsymlink) and `~/.local/state/merge-monitor/` owner-private (`0700` dir, `0600` state/lock files). Assignment titles, scopes, summaries, artifact strings, and Git overlapping file paths are treated as untrusted text and stripped of terminal control and BiDi override codepoints before entering a prompt; harnesses come strictly from the local config file, and dispatcher failures fail closed without wiping wake history.

Run `npm run verify:release` before publishing a release. This includes the local test/build gate and a fresh dependency advisory check; a clean advisory report does not prove that application code has no security defects.
