import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createBoardStore } from "../server/board.mjs";
import { validateConfig } from "../scripts/dispatch.mjs";
import { createReviewRunner } from "../server/automatic-reviews.mjs";

const project = "studio";
const start = {
  project,
  roundId: randomUUID(),
  agent: "writer",
  question: "Ship now?",
  plan: "Two steps.",
};
const feedback = { verdict: "revise", rationale: "Gap", recommendation: "Test" };
const config = {
  agents: [{ project, boardAgent: "muse-peer", harness: "muse", cwd: "/tmp", roundtables: true }],
  automaticReviews: { projects: [project], reviewers: ["muse", "opencode"], minFreeDiskGiB: 5 },
};
let folder, board, runner;
const reopen = () =>
  createBoardStore(join(folder, "board.json"), { dispatch: validateConfig(config) });
const round = () => board.view(project).room.roundtables[0];
const check = (agent) =>
  board.command("check-in", {
    project,
    agent,
    state: "working",
    task: "Plan",
    scope: "Discussion",
  });
const launch = (review, disk = async () => 5) => {
  runner = createReviewRunner(board, validateConfig(config), { review, disk });
  return runner.tick();
};
const only = (reviewers = ["auto-muse"]) =>
  board.command("roundtable-start", { ...start, reviewers });
const choose = (lead = "auto-muse") =>
  board.command("roundtable-choose", {
    project,
    agent: start.agent,
    roundId: start.roundId,
    lead,
    revision: round().revision,
    nextStep: "Write a proposal",
  });
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "automatic-"));
  board = await reopen();
  await check("writer");
  await check("muse-peer");
});
afterEach(async () => {
  await runner?.stop();
  await rm(folder, { recursive: true, force: true });
});

it("keeps disk floors separate and validates fixed recipients", () => {
  expect(validateConfig(config)).toMatchObject({
    minFreeDiskGiB: 50,
    automaticReviews: config.automaticReviews,
  });
  for (const bad of [
    { minFreeDiskGiB: 0 },
    { projects: [] },
    { reviewers: ["muse", "muse"] },
    { reviewers: ["sh"] },
    { command: "run" },
  ])
    expect(() =>
      validateConfig({ ...config, automaticReviews: { ...config.automaticReviews, ...bad } }),
    ).toThrow();
  expect(() =>
    validateConfig({ ...config, agents: [{ ...config.agents[0], boardAgent: "auto-muse" }] }),
  ).toThrow();
});
it("invites automatic peers without check-ins, skips duplicate chats and fences impersonation", async () => {
  expect(board.view("elsewhere").automaticReviewers).toBeUndefined();
  expect(board.view(project).automaticReviewers).toEqual(["auto-muse", "auto-opencode"]);
  await expect(check("auto-muse")).rejects.toThrow();
  await board.command("roundtable-start", start);
  expect(round().reviewers).toEqual(["auto-muse", "auto-opencode"]);
  expect(board.view(project).room.members).toHaveLength(2);
  await expect(
    board.command("roundtable-review", {
      project,
      roundId: start.roundId,
      agent: "auto-muse",
      ...feedback,
    }),
  ).rejects.toThrow();
  await board.command("roundtable-start", { ...start, roundId: randomUUID(), agent: "muse-peer" });
  expect(board.view(project).room.roundtables[1].reviewers).toEqual(["writer", "auto-opencode"]);
});
it("honors explicit regular recipients and never enrolls old rounds", async () => {
  await only(["muse-peer"]);
  expect(round().automatic).toBeUndefined();
  expect(board.pendingReviews()).toEqual([]);
  await expect(only(["auto-unknown"])).rejects.toThrow();
});
it("reserves before launch, persists independent reviews, and requires an affirmative proposal", async () => {
  await board.command("roundtable-start", start);
  const seen = [];
  await launch(async (job) => {
    expect(
      (await reopen()).pendingReviews().find((x) => x.messageId === job.messageId).status,
    ).toBe("running");
    seen.push(job.agent);
    return feedback;
  });
  await runner.drain();
  expect(seen.sort()).toEqual(["auto-muse", "auto-opencode"]);
  expect(round().reviews).toHaveLength(2);
  await runner.tick();
  expect(seen).toHaveLength(2);
  await choose();
  const [offer] = board.pendingReviews();
  expect(offer.reviews).toHaveLength(2);
  await board.advanceReview(offer, "running");
  await expect(
    board.advanceReview(offer, "replied", { accept: false, proposal: "Declined" }),
  ).rejects.toThrow();
  expect(round().phase).toBe("offered");
  await choose("auto-opencode");
  expect(await board.advanceReview(offer, "replied", { accept: true, proposal: "Late" })).toBe(
    false,
  );
  const [fresh] = board.pendingReviews();
  await board.advanceReview(fresh, "running");
  await board.advanceReview(fresh, "replied", { accept: true, proposal: "First check links." });
  board = await reopen();
  expect(round()).toMatchObject({
    phase: "closed",
    lead: "auto-opencode",
    proposal: "First check links.",
  });
});
it("holds without disk evidence, resumes once and never counts malformed responses", async () => {
  let space = NaN,
    calls = 0;
  await only();
  await launch(
    async () => {
      calls++;
      return {};
    },
    async () => space,
  );
  expect(round().automatic[0].status).toBe("held");
  space = 4.99;
  await runner.tick();
  expect(calls).toBe(0);
  space = 5;
  await runner.tick();
  await runner.drain();
  await runner.tick();
  expect(calls).toBe(1);
  expect(round().automatic[0].status).toBe("failed");
  expect(round().reviews).toHaveLength(0);
});
it("cancels stale requests, caps concurrent providers and waits for them on shutdown", async () => {
  const bigger = validateConfig({
    ...config,
    automaticReviews: { ...config.automaticReviews, reviewers: ["muse", "opencode", "qwen"] },
  });
  board = await createBoardStore(join(folder, "board.json"), { dispatch: bigger });
  await board.command("roundtable-start", start);
  let opened = 0,
    stopped = 0;
  runner = createReviewRunner(board, bigger, {
    disk: async () => 5,
    review: async (_job, _pool, signal) => {
      opened++;
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      stopped++;
      return feedback;
    },
  });
  await Promise.all([runner.tick(), runner.tick()]);
  expect(opened).toBe(2);
  await choose("writer");
  await runner.tick();
  await runner.stop();
  expect(stopped).toBe(2);
  expect(round().reviews).toEqual([]);
  expect(round().automatic.every((s) => s.status === "cancelled")).toBe(true);
});

it("never launches a saved invitation under a different configuration", async () => {
  await only();
  const disabled = validateConfig({ agents: config.agents });
  let contacted = false;
  runner = createReviewRunner(board, disabled, {
    review: async () => {
      contacted = true;
      throw new Error("unexpected");
    },
  });
  await runner.tick();
  await runner.drain();
  expect(contacted).toBe(false);
  expect(round().automatic[0].status).toBe("failed");
});

it("prevents a newly configured model from receiving another model's invitation", async () => {
  await only(["auto-opencode"]);
  const changed = validateConfig({
    ...config,
    automaticReviews: { ...config.automaticReviews, openCodeModel: "ollama/kimi-k3:cloud" },
  });
  let attempts = 0;
  runner = createReviewRunner(board, changed, {
    disk: async () => 5,
    review: async () => { attempts++; return feedback; },
  });
  await runner.tick();
  await runner.drain();
  expect(attempts).toBe(0);
  expect(round().automatic[0].status).toBe("failed");
});

it("keeps a board without automatic configuration compatible and prevents partial oversized audiences", async () => {
  const manual = await createBoardStore(join(folder, "board.json"));
  expect(manual.view(project)).not.toHaveProperty("automaticReviewers");
  const saved = board.view(project).room;
  const members = Array.from({ length: 99 }, (_, i) => ({
    ...saved.members[0],
    agent: "peer-" + i,
  }));
  const human = { ...saved.members[0], agent: "human" };
  const file = join(folder, "full.json");
  await writeFile(
    file,
    JSON.stringify({ version: 1, rooms: [{ ...saved, members: [human, ...members] }] }),
    { mode: 0o600 },
  );
  const full = await createBoardStore(file, { dispatch: validateConfig(config) });
  await expect(full.command("roundtable-start", { ...start, agent: "human" })).rejects.toThrow(
    /99/,
  );
  expect(full.view(project).room.messages).toEqual([]);
});

it("never retries a reserved job after a restart or accepts a late response", async () => {
  await board.command("roundtable-start", start);
  const [job, other] = board.pendingReviews();
  await board.advanceReview(job, "running");
  board = await reopen();
  await launch(async () => feedback);
  await runner.drain();
  expect(round().automatic[0].status).toBe("failed");
  expect(round().reviews.map((r) => r.agent)).toEqual([other.agent]);
  await choose("writer");
  expect(await board.advanceReview(job, "replied", feedback)).toBe(false);
});
