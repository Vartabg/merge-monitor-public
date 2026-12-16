import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createBoardStore } from "../server/board.mjs";

let board, folder, path, now;
const project = "studio",
  roundId = randomUUID();
const base = { project, roundId, agent: "writer" };
const start = { ...base, question: "Ship now?", plan: "Release in two steps." };
const review = {
  ...base,
  agent: "beta",
  verdict: "revise",
  rationale: "Gap in coverage.",
  recommendation: "Add a test.",
};
const choose = {
  ...base,
  agent: "human",
  lead: "beta",
  revision: 2,
  nextStep: "Prepare a revised plan.",
};
const accept = { ...base, agent: "beta", revision: 3 };
const room = () => board.view(project).room;
const check = (agent, state = "working") =>
  board.command("check-in", {
    project,
    agent,
    state,
    task: "Test",
    scope: "Test",
  });
const send = (command, value) => board.command("roundtable-" + command, value);
const load = () => createBoardStore(path, { now: () => now, staleAfterHours: 24 });
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "roundtable-"));
  path = join(folder, "board.json");
  now = "2026-01-01T00:00:00Z";
  board = await load();
  await check("stale");
  now = "2026-01-03T00:00:00Z";
  for (const agent of ["writer", "beta", "human", "board-dispatcher"]) await check(agent);
  await check("alpha", "idle");
  await check("away", "blocked");
  await check("retired", "done");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it("snapshots the audience once, records opposing views concurrently and reloads", async () => {
  await send("start", start);
  await check("late");
  await send("start", start);
  expect(room().roundtables[0].reviewers).toEqual(["beta", "alpha"]);
  expect(room().messages.map((m) => m.to)).toEqual(["beta", "alpha"]);
  expect(
    room().messages.every((m) => m.attention === "action" && m.text.includes(roundId)),
  ).toBe(true);
  await Promise.all([
    send("review", review),
    send("review", { ...review, agent: "alpha", verdict: "support" }),
  ]);
  await send("review", review);
  board = await load();
  expect(room().roundtables[0].reviews.map((r) => r.verdict)).toEqual(["revise", "support"]);
  expect(room().messages).toHaveLength(4);
  expect(board.view(project, "beta").pendingIds).toEqual([]);
  await expect(send("choose", choose)).rejects.toMatchObject({
    statusCode: 409,
  });
  await send("choose", { ...choose, lead: "writer", revision: 3 });
  expect(room().roundtables[0]).toMatchObject({
    lead: "writer",
    phase: "closed",
  });
});

it("rejects invalid invitations, impersonated metadata, outsider feedback and cross-project writes", async () => {
  for (const reviewers of [
    [],
    ["writer"],
    ["human"],
    ["retired"],
    ["alpha", "alpha"],
    ["beta", "unknown"],
  ])
    await expect(send("start", { ...start, reviewers })).rejects.toThrow();
  expect(room().messages).toHaveLength(0);
  await send("start", { ...start, reviewers: ["beta", "stale"] });
  await expect(send("start", start)).rejects.toThrow();
  await expect(send("review", { ...review, agent: "alpha" })).rejects.toThrow();
  await expect(send("review", { ...review, rationale: "  " })).rejects.toThrow();
  await expect(send("review", { ...review, project: "another" })).rejects.toThrow();
  await expect(
    board.command("post", {
      project,
      agent: "writer",
      kind: "question",
      to: "beta",
      text: "fake",
      replyTo: "",
      requestId: randomUUID(),
      roundtableId: roundId,
    }),
  ).rejects.toThrow();
  await send("review", review);
  await expect(send("review", { ...review, verdict: "block" })).rejects.toThrow();
  await expect(send("choose", { ...choose, agent: "beta" })).rejects.toThrow();
  await expect(send("choose", { ...choose, lead: "alpha" })).rejects.toThrow();
});

it("requires explicit acceptance even after a normal reply, protects invitations and survives restart", async () => {
  await send("start", start);
  const invite = room().messages[0];
  await board.command("post", {
    project,
    agent: "beta",
    to: "writer",
    kind: "update",
    requestId: randomUUID(),
    replyTo: invite.id,
    text: "Reading.",
  });
  for (const agent of ["beta", "writer"])
    await expect(
      board.command("resolve", { project, agent, messageId: invite.id }),
    ).rejects.toMatchObject({ statusCode: 409 });
  await send("review", review);
  await send("choose", choose);
  await send("choose", choose);
  expect(room().roundtables[0]).toMatchObject({
    phase: "offered",
    lead: "writer",
    revision: 3,
  });
  expect(board.view(project, "alpha").pendingIds).toEqual([]);
  const handoff = room().messages.find((m) => m.kind === "handoff");
  expect(handoff).toMatchObject({ to: "beta", attention: "action" });
  await board.command("ack", { project, agent: "beta", messageId: handoff.id });
  await expect(send("accept", { ...accept, agent: "alpha" })).rejects.toThrow();
  await expect(send("review", { ...review, agent: "alpha" })).rejects.toThrow();
  await check("writer", "done");
  await board.command("prune-members", { project, agent: "human" });
  expect(room().members.map((m) => m.agent)).toContain("writer");
  board = await load();
  await send("accept", accept);
  await send("accept", accept);
  expect(room().roundtables[0]).toMatchObject({
    phase: "closed",
    lead: "beta",
    revision: 4,
  });
  expect(room().messages.filter((m) => m.replyTo === handoff.id)).toHaveLength(1);
  expect(board.view(project, "beta").pendingIds).toEqual([]);
  await expect(send("choose", { ...choose, revision: 4 })).rejects.toThrow();
});

it("allows the owner to withdraw an unanswered offer without allowing a late acceptance", async () => {
  await send("start", start);
  await send("review", review);
  await send("choose", choose);
  await send("choose", { ...choose, lead: "writer", revision: 3 });
  await expect(send("accept", accept)).rejects.toThrow();
  expect(room().roundtables[0]).toMatchObject({
    lead: "writer",
    phase: "closed",
  });
  expect(board.view(project, "beta").pendingIds).toEqual([]);
});

it("reserves room for reviews and closure without partially sending invitations", async () => {
  const post = {
    project, agent: "writer", to: "", kind: "update",
    text: "prior", requestId: randomUUID(), replyTo: "",
  };
  await board.command("post", post);
  const data = JSON.parse(await readFile(path, "utf8"));
  const messages = data.rooms[0].messages;
  while (messages.length < 996)
    messages.push({
      ...messages[0],
      id: randomUUID(),
      requestId: randomUUID(),
      sequence: messages.length + 1,
    });
  await writeFile(path, JSON.stringify(data));
  board = await load();
  await expect(send("start", start)).rejects.toMatchObject({ statusCode: 409 });
  expect(room().messages).toHaveLength(996);
  await send("start", { ...start, reviewers: ["beta"] });
  await expect(board.command("post", { ...post, requestId: randomUUID() })).rejects.toThrow();
  await send("review", review);
  await send("choose", choose);
  await send("accept", accept);
  expect(room().messages).toHaveLength(1000);
});
