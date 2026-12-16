import { it, expect } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createBoardStore } from "../server/board.mjs";
import { createApi } from "../server/api.mjs";
import { boardClient } from "../scripts/board-client.mjs";

it("keeps older board readers and check-ins working after automatic enrollment", async () => {
  const folder = await mkdtemp(join(tmpdir(), "board-compat-"));
  const project = "demo";
  const dispatch = { agents: [], automaticReviews: { projects: [project], reviewers: ["muse"] } };
  const store = await createBoardStore(join(folder, "board.json"), { dispatch });
  const server = createServer(createApi({ repo() {} }, {}, undefined, store));
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    const fresh = boardClient(origin);
    const legacy = boardClient(origin, (url, init) => {
      const headers = new Headers(init.headers);
      headers.delete("X-Merge-Monitor-Board");
      return fetch(url, { ...init, headers });
    });
    const agent = "planner";
    const check = { project, agent, task: "Plan", scope: "Discussion", state: "working" };
    const first = await legacy("check-in", check);
    expect(Object.keys(first).sort()).toEqual([
      "asOf", "pendingIds", "room", "staleAfterHours", "staleAgents", "unreadIds",
    ]);
    const roundId = randomUUID();
    await fresh("roundtable-start", { project, agent, roundId, question: "Ready?", plan: "Stage rollout." });
    const old = await legacy("view", { project });
    expect(old.room.roundtables).toBeUndefined();
    expect(old.room.messages[0]).not.toHaveProperty("roundtableId");
    expect(old.room.messages).toHaveLength(1);
    const again = await legacy("check-in", { ...check, state: "idle" });
    expect(again.automaticReviewers).toBeUndefined();
    const updated = await fresh("view", { project });
    expect(updated.automaticReviewers).toEqual(["auto-muse"]);
    expect(updated.room.roundtables[0].automatic[0].status).toBe("queued");
    expect(updated.room.messages[0]).toEqual({ ...old.room.messages[0], roundtableId: roundId });
    expect(updated.room.members[0].state).toBe("idle");
    expect(store.pendingReviews()).toHaveLength(1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(folder, { recursive: true, force: true });
  }
});
