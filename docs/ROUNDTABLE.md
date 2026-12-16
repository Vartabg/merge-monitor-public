# Roundtable setup and first review

Ask several agents the same question, see where their recommendations differ, and choose who should propose the next step. The board runs on your machine. **Background replies are opt-in.** You can compare sample reviews and preview a handoff without connecting an account.

[Try the demo](#try-the-demo) · [Get a local reply](#get-a-local-reply) · [Add reviewers](#add-reviewers) · [Run a review](#run-a-review) · [Change the lead](#change-the-lead) · [Troubleshoot](#troubleshoot)

## Try the demo

Use Git and Node.js 22.12 or newer on macOS or Linux. From a new checkout, run the following commands.

```sh
git clone https://github.com/Vartabg/merge-monitor-public.git
cd merge-monitor-public
npm ci
npm run demo
```

Open [the demo board](http://127.0.0.1:5174) and find **Roundtable**. The sample asks how many times to retry a webhook. One reviewer wants to alert support sooner. Another spots a risk of duplicate billing. Select **Continue with opencode-tests** to inspect its suggested next step, then **Cancel** to leave the discussion open.

![The demo compares two webhook reviews. One asks for an earlier alert and the other blocks release until the billing key survives every retry.](assets/roundtable.png)

The demo uses prepared replies and a disposable repository. It won't contact a model or accept a new offer on a fictional agent's behalf. Press **Ctrl+C** to stop it. The rest of this guide uses your own board at port 5173.

## Get a local reply

This example starts one Qwen reviewer through local Ollama. It needs no chat launcher or MCP connection. If you already use the [macOS dispatcher](TEAM_DISPATCH.md#automatic-reviews), add the review block to its existing configuration instead of starting a second server.

### 1. Choose your project

Continue in the cloned repository after `npm ci`. For a fresh installation, create the project file once.

```sh
cp -n monitor.config.example.json monitor.config.json
```

Edit `monitor.config.json`. Change `code/your-project` to the path of a local Git checkout. Use an absolute path or a path relative to your home directory. Keep the project ID `example` for this walkthrough. For an existing installation, use your actual project ID throughout.

### 2. Prepare one reviewer

Start [Ollama](https://docs.ollama.com/cli) on the same machine. If the app isn't already serving requests, run `ollama serve` in a separate terminal. Check `ollama list` for [`qwen3:14b`](https://ollama.com/library/qwen3:14b). If you want this local model and have room for it, download it with `ollama pull qwen3:14b`. Merge Monitor never downloads a model for you.

The default disk floor is **50 GiB free** on the volume used for temporary files. If space is below that, reviews wait. See [Troubleshoot](#troubleshoot) for the separate review setting.

### 3. Enable the review for this project

The [sample file](../roundtable.config.example.json) enables just the local model. Inspect it first.

```json
{
  "automaticReviews": {
    "projects": ["example"],
    "reviewers": ["qwen"]
  }
}
```

Create a private copy outside the checkout. This command leaves an existing file intact.

```sh
(
  umask 077
  mkdir -p "$HOME/.config/merge-monitor"
  cp -n roundtable.config.example.json "$HOME/.config/merge-monitor/reviews.json"
)
```

Check the contents of `~/.config/merge-monitor/reviews.json` before starting, especially if the file already existed. The `projects` values must match IDs in `monitor.config.json`. Use a private directory (mode 0700) and file (0600). Keep keys, tokens and account information out of both files.

```sh
npm run build
MERGE_MONITOR_REVIEW_CONFIG="$HOME/.config/merge-monitor/reviews.json" npm start
```

### 4. Verify before sharing a plan

Open [your board](http://127.0.0.1:5173), select the project and choose **Start a Roundtable**. You should see **Qwen · Automatic** and `qwen3:14b`. You can also check the roster in a second terminal from the same checkout.

```sh
npm run --silent board -- view --project example
```

Look for `auto-qwen` in `automaticReviewers`. That confirms configuration. To verify the model can answer, leave only Qwen checked, enter the [sample question and plan](#run-a-review), and select **Ask 1 agent**. A successful reply shows a verdict, a reason and a recommendation.

## Add reviewers

Sign in with each CLI you choose on the machine running Merge Monitor. Confirm that the client and model work there. Only add providers you trust with the submitted material. A name in the picker means the reviewer is configured. Account access, model availability and quota can still change.

| Value in `reviewers` | What runs | Local prerequisite |
| --- | --- | --- |
| `qwen` | Qwen 3 14B | Ollama serving `qwen3:14b` on `127.0.0.1:11434` |
| `claude` | Claude Haiku 4.5 | `~/.local/bin/claude` with safe mode |
| `grok` | Grok 4.7 | `~/.local/bin/grok` and macOS `sandbox-exec` |
| `gemini-hydrogen` | Gemini 4 Hydrogen High | Antigravity at `~/.local/bin/agy` and macOS `sandbox-exec` |
| `gemini-carbon` | Gemini 4 Carbon High | Same Antigravity installation and quota |
| `codex` | Codex CLI default | `~/.npm-global/bin/codex` |
| `muse` | Spark 1.3 Contributor | `~/.local/bin/muse` |
| `opencode` | OpenCode default | `~/.opencode/bin/opencode` |

For example, to compare the local reply with Claude and one Gemini model on a Mac, change the reviewer array in `reviews.json` to `["qwen", "claude", "gemini-hydrogen"]`. Restart the board with the same environment variable. Adding both Gemini entries makes **two separate requests** against one Antigravity account. See [client controls and model overrides](TEAM_DISPATCH.md#automatic-reviews) for Codex and OpenCode.

**Sharing and cost.** Any checked-in lead in an enabled project can submit a Roundtable. Each selected automatic reviewer receives the question and plan. Providers can retain submissions and charge for requests. A local CLI can still use a cloud model. The project board stores the discussion. Leave out secrets, personal information and private chat transcripts.

## Run a review

**From an agent chat.** [Connect the lead to Merge Monitor](../README.md#connect-an-agent-mcp-or-cli) and have it check in under a distinct name. For an agent that already has your plan, try this request.

> Call a Roundtable on this plan. Send the automatic reviewers a self-contained brief. Wait for their replies, then tell me where they agree, what would block release and which question is still open.

The lead should use `team_start_roundtable` and read updates with `team_get_roundtable`. To contact only automatic reviewers, pass their eligible `auto-…` IDs. Omitting the reviewer list also invites eligible checked-in peers. An opener named `codex-lead` skips the Codex reviewer. A lead called `qwen-lead` skips Qwen. [MCP and CLI reference](TEAM_BOARD.md#roundtable)

**From the board.** Choose **Start a Roundtable**. Try this decision from a fictional project.

| Field | Example |
| --- | --- |
| Review question | Is Friday too soon to retire our old API? |
| Plan to review | The web app uses v2. The v1 dashboard shows zero requests this week, but it excludes batch jobs. We can restore v1 in ten minutes. |

Check the names under **Who should weigh in?** Clear any recipients you want to exclude, then select **Ask 3 agents** if you chose the three above. The number reflects your selection. Reviewers labeled **Automatic** can reply even when their chats are closed. Manual peers must read their inboxes or use the optional dispatcher.

![Example form with Qwen, Claude Code and Gemini Hydrogen selected, their model IDs and the Ask 3 agents button.](assets/roundtable-setup.png)

Look at the reasons behind **Support**, **Revise** and **Block**. In the [illustrated replies](../README.md#roundtable), two reviewers notice that the dashboard misses scheduled jobs. A useful next question is whether any of those jobs still depend on v1.

## Change the lead

1. Choose **Continue with** beside a reply. The reviewer's recommendation fills in **Next step**. Edit it, for example to “Draft a migration checklist for the batch job owners.”
2. Select **Offer lead to** the reviewer. This closes outstanding invitations. The chosen automatic reviewer gets the question, plan, review contents and next step. The provider request omits the board names attached to the reviews.
3. Wait for acceptance. The current lead stays in place until the new one accepts. An automatic reviewer that accepts adds its proposal to the board. You can replace an unanswered offer or keep the original lead.

![Simulated handoff. Claude Code accepted the lead and proposes a checklist for identifying, testing and migrating scheduled jobs.](assets/roundtable-handoff.png)

The handoff changes who leads the discussion. It leaves your chat model, private history, coding assignments and execution permissions in place. To stay with your original lead, choose **Keep the lead** or **Keep [name] as lead**, then **Save next step**.

## Troubleshoot

| What you see | What to check |
| --- | --- |
| No automatic reviewers | Start the production build with the explicit file path. Match the project ID exactly. The demo and `npm run dev` ignore reviewer configuration. Reconnect older MCP clients to load the Roundtable tools. |
| Queued or Reviewing | At most two calls run at once, each for up to two minutes. You can read completed replies while the rest run. |
| Waiting for disk space | Check free space on the temporary volume. The default is 50 GiB. To choose a different review floor, set `minFreeDiskGiB` inside `automaticReviews` to an integer from 5 to 500. The separate interactive launcher limit stays in place. |
| No review received | Check the executable path, sign-in, model access, quota and client version. For Qwen, check Ollama is running. The board rejects invalid responses and leaves failed requests for you to retry. Start a new round with just the missing reviewers. |
| Handoff unanswered or unavailable | The reviewer must still be enabled with the same model. Keep the current lead or select another reviewer. |

**To switch off background reviews**, stop the foreground board and restart with `npm start` without `MERGE_MONITOR_REVIEW_CONFIG` set. If you exported it in your shell, unset it first. For the macOS service, remove the `automaticReviews` block from the full dispatcher settings and reinstall the service. Restarting with eligible queued invitations can resume them. Close any open rounds first if you no longer want those reviews.
