import { expect, it, vi } from "vitest";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { startDemo } from "../scripts/demo-live.mjs";
import { runDispatch, validateConfig } from "../scripts/dispatch.mjs";

it("dispatches a real invitation once, then a separate offered handoff after restart", async () => {
  const demo = await startDemo({ port: 0 });
  try {
    const project = "demo-app",
      agent = "opencode-tests",
      lead = "claude-builder",
      roundId = randomUUID();
    const configPath = join(demo.tempRoot, "agents.json"),
      statePath = join(demo.tempRoot, "dispatch-state.json");
    const worker = { project, boardAgent: agent, cwd: demo.repoDir, harness: "opencode" };
    expect(() => validateConfig({ agents: [{ ...worker, roundtables: "true" }] })).toThrow(
      /roundtables/,
    );
    const configure = async (enabled) =>
      writeFile(configPath, JSON.stringify({ agents: [{ ...worker, roundtables: enabled }] }), {
        mode: 0o600,
      });
    const open = vi.fn();
    const prompts = () =>
      open.mock.calls.map(([, prompt]) => prompt).filter((p) => p.includes(roundId));
    const run = () =>
      runDispatch({
        configPath,
        statePath,
        once: true,
        origin: demo.url,
        open,
        log: vi.fn(),
        notify: vi.fn(),
        diskFreeGiB: async () => 100,
      });
    const board = demo.service.board;
    await board.command("roundtable-start", {
      project,
      agent: lead,
      question: "Ready?",
      plan: "Private example content",
      reviewers: [agent],
      roundId,
    });
    await configure(false);
    await run();
    expect(prompts()).toHaveLength(0);
    await configure(true);
    await run();
    await run();
    expect(prompts()).toHaveLength(1);
    expect(prompts()[0]).toContain("team_review_roundtable");
    expect(prompts()[0]).not.toContain("Private example content");
    await board.command("roundtable-review", {
      project,
      agent,
      roundId,
      verdict: "support",
      rationale: "All checks pass.",
      recommendation: "Proceed.",
    });
    await board.command("roundtable-choose", {
      project,
      agent: lead,
      roundId,
      revision: 2,
      lead: agent,
      nextStep: "Draft a summary.",
    });
    await run();
    expect(prompts()).toHaveLength(2);
    expect(prompts()[1]).toContain("team_accept_roundtable");
    await board.command("roundtable-accept", { project, agent, roundId, revision: 3 });
    await run();
    expect(prompts()).toHaveLength(2);
  } finally {
    await demo.close();
  }
});
