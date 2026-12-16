import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { dispatchRoundtables } from "../scripts/roundtable-dispatch.mjs";

const project = "demo";
const boardAgent = "helper";
const writer = "writer";
const uuid = () => randomUUID().toLowerCase();

function agent(over = {}) {
  return {
    project,
    boardAgent,
    harness: "muse",
    cwd: "/tmp/project",
    roundtables: true,
    ...over,
  };
}

function question({ roundId, id, to = boardAgent, extra = {} } = {}) {
  return {
    id: id ?? uuid(),
    roundtableId: roundId,
    project,
    kind: "question",
    agent: writer,
    to,
    attention: "action",
    acknowledgedAt: "",
    resolvedAt: "",
    text: "UNTRUSTED",
    ...extra,
  };
}

function room({ roundId = uuid(), phase = "open", messages = null, choice = undefined } = {}) {
  const q = messages ?? [question({ roundId })];
  const round = {
    roundId,
    phase,
    reviewers: [boardAgent],
    reviews: [],
    openedBy: writer,
    lead: writer,
  };
  if (choice) round.choice = choice;
  return { project, roundtables: [round], messages: q };
}

function ctx({
  ag = agent(),
  rm = room(),
  boardImpl = null,
  state = { wakes: {} },
  overrides = {},
} = {}) {
  const board = vi.fn(boardImpl ?? (async () => ({ room: rm })));
  const order = [];
  const save = vi.fn(async () => {
    order.push("save");
  });
  const open = vi.fn(async () => {
    order.push("open");
  });
  const log = vi.fn();
  const base = {
    config: { agents: [ag] },
    board,
    state,
    save,
    open,
    log,
    dryRun: false,
    remaining: 2,
    held: () => false,
    ...overrides,
  };
  return { ...base, board, save, open, log, order };
}

describe("roundtable dispatch", () => {
  it("ignores agents without opt-in", async () => {
    const roundId = uuid();
    const c = ctx({
      ag: agent({ roundtables: undefined }),
      rm: room({ roundId }),
    });
    await dispatchRoundtables(c);
    expect(c.open).not.toHaveBeenCalled();
  });

  it("wakes for the ninth request after eight ordinary messages", async () => {
    const roundId = uuid();
    const ordinary = Array.from({ length: 8 }, () => ({
      id: uuid(),
      project,
      kind: "update",
      agent: writer,
      to: boardAgent,
      attention: "fyi",
      acknowledgedAt: "",
      resolvedAt: "",
      text: "ok",
    }));
    const rm = room({
      roundId,
      messages: [...ordinary, question({ roundId })],
    });
    const c = ctx({ rm });
    await dispatchRoundtables(c);
    expect(c.open).toHaveBeenCalledTimes(1);
  });

  it("suppresses superseded actions on the second fresh read", async () => {
    const roundId = uuid();
    const msg = question({ roundId });
    const first = room({ roundId, messages: [msg] });
    const second = room({
      roundId,
      messages: [{ ...msg, resolvedAt: "2026-12-16T00:00:00Z" }],
    });
    const c = ctx({});
    c.board.mockResolvedValueOnce({ room: first }).mockResolvedValueOnce({ room: second });
    await dispatchRoundtables(c);
    expect(c.open).not.toHaveBeenCalled();
  });

  it("dedups across restart with persisted state", async () => {
    const roundId = uuid();
    const msg = question({ roundId });
    const state = { wakes: {} };
    const first = ctx({ rm: room({ roundId, messages: [msg] }), state });
    await dispatchRoundtables(first);
    expect(first.open).toHaveBeenCalledTimes(1);
    const second = ctx({
      rm: room({ roundId, messages: [msg] }),
      state: structuredClone(state),
    });
    await dispatchRoundtables(second);
    expect(second.open).not.toHaveBeenCalled();
  });

  it("persists reservation before launch and blocks launch on save failure", async () => {
    const roundId = uuid();
    const c = ctx({ rm: room({ roundId }) });
    await dispatchRoundtables(c);
    expect(c.order).toEqual(["save", "open"]);
    const bad = ctx({ rm: room({ roundId: uuid() }) });
    bad.save.mockRejectedValueOnce(new Error("disk full"));
    await expect(dispatchRoundtables(bad)).rejects.toThrow(/disk full/);
    expect(bad.open).not.toHaveBeenCalled();
  });

  it("rejects invalid ids without launching", async () => {
    const c = ctx({ rm: room({ roundId: "NOT-A-UUID" }) });
    await dispatchRoundtables(c);
    expect(c.open).not.toHaveBeenCalled();
    expect(c.log).toHaveBeenCalled();
  });

  it("honours cap and disk gates", async () => {
    const capped = ctx({ rm: room(), overrides: { remaining: 0 } });
    await dispatchRoundtables(capped);
    expect(capped.open).not.toHaveBeenCalled();
    const held = ctx({ rm: room(), overrides: { held: () => true } });
    await dispatchRoundtables(held);
    expect(held.open).not.toHaveBeenCalled();
  });

  it("prompts with roundId for offered handoffs without message text", async () => {
    const roundId = uuid();
    const msg = question({
      roundId,
      extra: { kind: "handoff", text: "UNTRUSTED-SECRET" },
    });
    const rm = room({
      roundId,
      phase: "offered",
      messages: [msg],
      choice: { lead: boardAgent, agent: writer },
    });
    rm.roundtables[0].reviews.push({ agent: boardAgent });
    const c = ctx({ rm });
    await dispatchRoundtables(c);
    expect(c.open).toHaveBeenCalledTimes(1);
    const prompt = String(c.open.mock.calls[0][1]);
    expect(prompt).toContain(roundId);
    expect(prompt).not.toContain("UNTRUSTED-SECRET");
  });
});
