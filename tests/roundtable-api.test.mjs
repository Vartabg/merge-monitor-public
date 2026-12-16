import { it, expect, afterEach, beforeEach } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createBoardStore } from "../server/board.mjs";
import { createApi } from "../server/api.mjs";
import { boardClient, runBoard } from "../scripts/board-client.mjs";

let dir, server, origin, client;
const project = "studio",
  roundId = randomUUID();
const base = { project, roundId };
const start = {
  ...base,
  agent: "lead",
  question: "How should we release?",
  plan: "Release in stages.",
};
const review = {
  ...base,
  agent: "peer",
  verdict: "block",
  rationale: "Recovery is missing.",
  recommendation: "Prove rollback.",
};
const choose = {
  ...base,
  agent: "lead",
  revision: 2,
  lead: "peer",
  nextStep: "Describe recovery.",
};
const accept = { ...base, agent: "peer", revision: 3 };
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mm-roundtable-"));
  const board = await createBoardStore(join(dir, "state.json"));
  const monitor = {
    repo(id) {
      if (id !== project)
        throw Object.assign(new Error("Unknown project"), { statusCode: 404 });
    },
  };
  server = createServer(createApi(monitor, {}, undefined, board));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  origin = "http://127.0.0.1:" + server.address().port;
  client = boardClient(origin);
  for (const agent of ["lead", "peer", "other"])
    await client("check-in", {
      project,
      agent,
      task: "Review",
      scope: "Plan",
      state: "working",
    });
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
});

it("enforces every write boundary and rejects stale or unauthorized requests", async () => {
  for (const [command, body, invalid] of [
    ["start", start, { plan: " " }],
    ["review", review, { agent: "lead" }],
    ["choose", choose, { revision: 1 }],
    ["accept", accept, { agent: "other" }],
  ]) {
    const name = "roundtable-" + command;
    const res = await fetch(origin + "/api/board/" + name, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(403);
    await expect(client(name, { ...body, ...invalid })).rejects.toThrow();
    const report = await client(name, body);
    expect(report.room.roundtables[0].roundId).toBe(roundId);
  }
});

it("carries the same brief and opposing opinions across independent MCP connections and CLI", async () => {
  const clients = [];
  const connect = async (name) => {
    const c = new Client({ name, version: "1.0" });
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(process.cwd(), "scripts/board-mcp.mjs")],
        env: { ...process.env, MERGE_MONITOR_ORIGIN: origin },
      }),
    );
    clients.push(c);
    return async (tool, args) => {
      const result = await c.callTool({ name: tool, arguments: args });
      expect(result.isError, result.content[0].text).not.toBe(true);
      return JSON.parse(result.content[0].text);
    };
  };
  try {
    const lead = await connect("lead"),
      peer = await connect("peer");
    const made = await lead("team_start_roundtable", start);
    expect(made.waitingOn).toEqual(["peer", "other"]);
    expect(made.revision).toBe(1);
    const inbox = await peer("team_roundtable_inbox", {
      project,
      agent: "peer",
    });
    expect(inbox.requests).toEqual([
      expect.objectContaining({
        roundId,
        task: "review",
        question: start.question,
      }),
    ]);
    const pending = lead("team_get_roundtable", {
      ...base,
      afterRevision: 1,
      waitSeconds: 4,
    });
    await peer("team_review_roundtable", review);
    expect((await pending).waitingOn).toEqual(["other"]);
    expect((await peer("team_roundtable_inbox", { project, agent: "peer" })).requests).toEqual(
      [],
    );
    const brief = await peer("team_get_roundtable", {
      ...base,
      briefOnly: true,
    });
    expect(brief.plan).toBe(start.plan);
    expect(JSON.stringify(brief)).not.toContain(review.rationale);
    const path = join(dir, "input.json");
    await writeFile(
      path,
      JSON.stringify({
        ...review,
        agent: "other",
        verdict: "support",
        rationale: "Staged delivery is reversible.",
      }),
    );
    await runBoard(["roundtable-review", "--origin", origin, "--input", path]);
    const report = await lead("team_get_roundtable", base);
    expect(report.byVerdict).toEqual({
      block: ["peer"],
      revise: [],
      support: ["other"],
    });
    expect(report.reviews[0].recommendation).toBe(review.recommendation);
    expect(report.waitingOn).toEqual([]);
    const offered = await lead("team_choose_roundtable_lead", {
      ...choose,
      revision: report.revision,
    });
    expect(offered.lead).toBe("lead");
    const handoff = await runBoard([
      "roundtable-inbox",
      "--project",
      project,
      "--agent",
      "peer",
      "--origin",
      origin,
    ]);
    expect(handoff.requests[0]).toMatchObject({
      roundId,
      task: "accept",
      revision: offered.revision,
    });
    await peer("team_accept_roundtable", {
      ...accept,
      revision: offered.revision,
    });
    const final = await runBoard([
      "roundtable-show",
      "--project",
      project,
      "--round-id",
      roundId,
      "--origin",
      origin,
    ]);
    expect(final).toMatchObject({
      lead: "peer",
      phase: "closed",
      plan: start.plan,
      choice: { nextStep: choose.nextStep },
    });
    expect(final.reviews).toHaveLength(2);
    expect(final.messages).toBeUndefined();
  } finally {
    await Promise.all(clients.map((c) => c.close()));
  }
});
