// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import axe from "axe-core";
import { Roundtable } from "../src/Roundtable";
import type { Report } from "../src/boardHelpers";
import type { components } from "../src/api.generated";

afterEach(cleanup);
const at = "2026-12-16T15:00:00Z";
const members = ["writer", "peer", "other", "human", "board-dispatcher", "stale"].map((agent) => ({
  agent,
  state: "working" as const,
  task: "Review",
  scope: "Test",
  checkedInAt: at,
  lastReadAt: "",
  lastReadSequence: 0,
}));
const room: Report["room"] = {
  project: "demo",
  goal: "Ship",
  goalAt: at,
  goalBy: "writer",
  revision: 2,
  members,
  messages: [],
};
const round: components["schemas"]["Roundtable"] = {
  roundId: crypto.randomUUID(),
  openedBy: "writer",
  openedAt: at,
  lead: "writer",
  question: "Should we ship?",
  plan: "Stage the release.",
  revision: 2,
  phase: "open",
  audience: "all",
  reviewers: ["peer", "other"],
  reviews: [
    {
      agent: "peer",
      verdict: "revise",
      rationale: "Not tested yet.",
      recommendation: "Add tests.",
      at,
    },
  ],
};
const view = (act: () => Promise<boolean>, r?: typeof round, disabled = false) => (
  <main>
    <h1>Board</h1>
    <Roundtable
      room={{ ...room, roundtables: r ? [r] : [] }}
      stale={new Set(["stale"])}
      disabled={disabled}
      act={act}
    />
  </main>
);

it("preselects background seats without duplicate chats and shows a failed review separately", async () => {
  const user = userEvent.setup();
  const act = vi.fn().mockResolvedValue(true);
  const auto = {
    ...round,
    reviewers: ["peer", "auto-muse"],
    automatic: [{ agent: "auto-muse", model: "Example", status: "failed" as const }],
  };
  render(
    <Roundtable
      room={{ ...room, roundtables: [auto] }}
      automatic={["auto-muse"]}
      aliases={["peer"]}
      stale={new Set()}
      disabled={false}
      act={act}
    />,
  );
  expect(screen.getByText(/No review received/)).toBeVisible();
  expect(screen.queryByText(/Waiting for Muse/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Start a Roundtable" }));
  expect(screen.getByRole("checkbox", { name: /Muse/ })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /peer/ })).not.toBeChecked();
  expect(screen.getByText(/account quota/)).toBeVisible();
});

it("shows the accepted automatic proposal alongside the original next step", () => {
  render(
    view(vi.fn(), {
      ...round,
      phase: "closed",
      acceptedAt: at,
      lead: "auto-muse",
      proposal: "Check the links before release.",
      choice: { lead: "auto-muse", agent: "writer", nextStep: "Draft a plan.", revision: 2 },
    }),
  );
  expect(screen.getByText(/Check the links before release/)).toBeVisible();
  expect(screen.getByText(/Draft a plan/)).toBeVisible();
});

it("preselects current helpers, keeps a failed draft and reuses its ID on retry", async () => {
  const user = userEvent.setup();
  const act = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  render(view(act));
  const start = screen.getByRole("button", { name: "Start a Roundtable" });
  await user.click(start);
  expect(screen.getByLabelText("Review question")).toHaveFocus();
  expect(screen.getByRole("checkbox", { name: /stale/ })).not.toBeChecked();
  expect(screen.queryByRole("checkbox", { name: /dispatcher|human/ })).toBeNull();
  await user.type(screen.getByLabelText("Review question"), "Ship?");
  await user.type(screen.getByLabelText("Plan to review"), "Launch now");
  await user.click(screen.getByRole("checkbox", { name: /other/ }));
  const send = screen.getByRole("button", { name: "Ask 2 agents" });
  await user.click(send);
  await user.click(send);
  expect(act).toHaveBeenCalledTimes(2);
  expect(act.mock.calls[0]).toEqual([
    "roundtable-start",
    expect.objectContaining({
      reviewers: ["writer", "peer"],
      question: "Ship?",
      plan: "Launch now",
    }),
  ]);
  expect(act.mock.calls[0]).toEqual(act.mock.calls[1]);
  expect(start).toHaveFocus();
});

it("keeps the selected recommendation but requires deliberate adoption of a new review", async () => {
  const user = userEvent.setup(),
    act = vi.fn().mockResolvedValue(true);
  const ui = render(view(act, round));
  expect(screen.getByText(/Waiting for other/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Continue with peer" }));
  const next = screen.getByLabelText("Next step");
  expect(next).toHaveValue("Add tests.");
  await user.type(next, " Then review.");
  const updated = {
    ...round,
    revision: 3,
    reviews: [
      ...round.reviews,
      { ...round.reviews[0], agent: "other", verdict: "support" as const },
    ],
  };
  ui.rerender(view(act, updated));
  const offer = screen.getByRole("button", { name: "Offer lead to peer" });
  expect(offer).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Use latest reviews" }));
  const results = await axe.run(ui.container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(results.violations).toEqual([]);
  await user.click(offer);
  expect(act).toHaveBeenCalledWith("roundtable-choose", {
    roundId: round.roundId,
    lead: "peer",
    nextStep: "Add tests. Then review.",
    revision: 3,
  });
});

it("distinguishes an offer from acceptance and blocks writes when offline", async () => {
  const choice = {
    agent: "human",
    lead: "peer",
    revision: 2,
    nextStep: "Add recovery.",
  };
  const ui = render(view(vi.fn(), { ...round, choice, phase: "offered", revision: 3 }, true));
  expect(screen.getByText(/Waiting for peer to accept/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Keep writer as lead" })).toBeDisabled();
  ui.rerender(
    view(vi.fn(), {
      ...round,
      choice,
      phase: "closed",
      lead: "peer",
      revision: 4,
      acceptedAt: at,
    }),
  );
  expect(screen.getByText(/peer accepted the lead/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Keep writer as lead" })).not.toBeInTheDocument();
});

it("offers keyboard cancel and returns focus", async () => {
  const user = userEvent.setup();
  render(view(vi.fn()));
  const start = screen.getByRole("button", { name: "Start a Roundtable" });
  start.focus();
  await user.keyboard("{Enter}");
  await user.keyboard("{Escape}");
  expect(start).toHaveFocus();
});
