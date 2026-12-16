import { it, expect } from "vitest";
import {
  reviewConfig,
  reviewerModel,
  reviewAudience,
  reservedReviewer,
} from "../scripts/review-config.mjs";
import { reviewPrompt, readReview, reviewSpec } from "../scripts/review-adapters.mjs";
import { reviewerName } from "../src/boardHelpers.ts";
const reviewers = ["claude", "grok", "gemini-hydrogen", "gemini-carbon"];
const pool = reviewConfig({ projects: ["studio"], reviewers }).automaticReviews;
const ids = reviewers.map((id) => "auto-" + id);
const [claude, grok, hydrogen, carbon] = ids;
const model = (agent) => reviewerModel(pool, agent);
const opinion = { verdict: "support", rationale: "safe", recommendation: "proceed" };
const text = JSON.stringify(opinion);
const stream = (...events) => events.map((e) => JSON.stringify(e)).join("\n");

it("reserves each identity and skips the matching lead", () => {
  const audience = (agent) =>
    reviewAudience({ agents: [], automaticReviews: pool }, "studio", agent).automaticReviewers;
  expect(audience("owner")).toEqual(ids);
  expect(audience("antigravity-1")).toEqual([claude, grok]);
  expect(audience("gemini-hydrogen-2")).toEqual([claude, grok, carbon]);
  expect(audience("agy-1")).toEqual([claude, grok]);
  expect(audience("gemini-carbon-2")).toEqual([claude, grok, hydrogen]);
  expect(audience("claude.dev")).toEqual([grok, hydrogen, carbon]);
  expect(audience("grok-reader")).toEqual([claude, hydrogen, carbon]);
  expect(new Set(ids.map(model)).size).toBe(4);
  for (const id of ids) {
    expect(reservedReviewer(id)).toBe(true);
    expect(reviewerName(id)).not.toBe(id);
  }
  expect(() => reviewConfig({ ...pool, reviewers: ["cursor"] })).toThrow();
});
it("sends only the submitted brief and anonymous handoff content", () => {
  const brief = { question: "Review this?", plan: "Email @local-file" };
  const job = {
    ...brief,
    agent: "private-name",
    project: "private-repo",
    reviews: [{ ...opinion, agent: "private-peer", extra: "private-field" }],
  };
  const body = (p) => JSON.parse(p.split("\n").at(-1));
  expect(body(reviewPrompt(job))).toEqual(brief);
  const handoff = reviewPrompt({ ...job, nextStep: "Outline" });
  expect(handoff).not.toMatch(/private|@local/);
  expect(body(handoff)).toEqual({ ...brief, nextStep: "Outline", reviews: [opinion] });
});
it("fails closed on model mismatch, multiple results, refusals, and tool attempts", () => {
  const ca = {
    type: "result",
    result: "\u0060\u0060\u0060json\n" + text + "\n\u0060\u0060\u0060",
    is_error: false,
    stop_reason: "end_turn",
    num_turns: 1,
    permission_denials: [],
    modelUsage: { [model(claude)]: {} },
  };
  const gr = { text, num_turns: 1, stopReason: "end_turn", modelUsage: { "grok-4.7-build": {} } };
  expect(readReview(claude, stream(ca))).toEqual(opinion);
  expect(readReview(grok, stream(gr))).toEqual(opinion);
  for (const [agent, value] of [
    [claude, { ...ca, is_error: true }],
    [claude, { ...ca, permission_denials: [{}] }],
    [grok, { ...gr, stopReason: "tool_use" }],
    [grok, { ...gr, modelUsage: { other: {} } }],
    [grok, { ...gr, num_turns: 2 }],
  ]) {
    expect(() => readReview(agent, stream(value))).toThrow();
  }
  expect(() => readReview(grok, stream(gr, gr))).toThrow();
  for (const agent of [hydrogen, carbon]) {
    const init = { event: "init", conversation_id: "new", init: { model: model(agent) } };
    const response = {
      event: "step_update",
      step_update: { step_type: "agent_response", state: "DONE" },
    };
    const end = {
      event: "result",
      result: {
        status: "SUCCESS",
        num_turns: 1,
        response: JSON.stringify({ accept: true, proposal: "Next" }),
        conversation_id: "new",
      },
    };
    expect(readReview(agent, stream(init, response, end))).toEqual({
      accept: true,
      proposal: "Next",
    });
    for (const out of [
      stream(init, response, end, end),
      stream(init, response, { ...end, result: { ...end.result, conversation_id: "different" } }),
      stream(init, response, { ...end, result: { ...end.result, num_turns: 2 } }),
      stream(init, response),
      stream(init, { event: "error" }, response, end),
      stream(
        init,
        { event: "step_update", step_update: { step_type: "tool", state: "ERROR" } },
        response,
        end,
      ),
      stream(init, response, { ...end, result: { ...end.result, status: "ERROR" } }),
      stream({ ...init, init: { model: "other" } }, response, end),
    ])
      expect(() => readReview(agent, out)).toThrow();
  }
});
it("constructs only fixed one-turn commands with explicit deny controls", () => {
  for (const agent of ids) {
    const { args, env } = reviewSpec(agent, "/tmp", pool);
    expect(args).not.toContain("--dangerously-skip-permissions");
    expect(args).not.toContain("--continue");
    expect(Object.keys(env).some((k) => /TOKEN|API_KEY/.test(k))).toBe(false);
    if (agent === claude)
      expect(args).toEqual(
        expect.arrayContaining([
          "--safe-mode",
          "--tools",
          "",
          "--no-session-persistence",
          "--strict-mcp-config",
          "--disable-slash-commands",
        ]),
      );
    else if (agent === grok)
      expect(args).toEqual(
        expect.arrayContaining([
          "--verbatim",
          "--tools",
          "",
          "--deny",
          "*",
          "--no-subagents",
          "--disable-web-search",
          "plan",
        ]),
      );
    else {
      expect(args).toEqual(expect.arrayContaining(["--sandbox", "plan", model(agent)]));
      const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
      expect(settings.permissions.deny).toEqual(
        expect.arrayContaining([
          "command(*)",
          "mcp(*)",
          "read_file(*)",
          "write_file(*)",
          "read_url(*)",
          "execute_url(*)",
          "download_url(*)",
        ]),
      );
      expect(settings.useG1Credits).toBe(false);
    }
  }
});
