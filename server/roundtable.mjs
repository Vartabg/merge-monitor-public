import { randomUUID } from "node:crypto";

function fail(message, statusCode = 409) {
  throw Object.assign(new Error(message), { statusCode });
}
const dispatcherScope =
  "Dispatcher only: opens chats, posts claim-deadline escalations. Never edits project files.";
const canReview = (m, agent) =>
  m.agent !== agent &&
  m.agent !== "human" &&
  m.state !== "done" &&
  m.agent !== "board-dispatcher" &&
  m.scope !== dispatcherScope;

// Room for every pending response, an offer and its acceptance. A replacement
// offer needs a spare slot, but returning to the opener is always possible.
export function checkRoundtableCapacity(room) {
  const reserved = (room.roundtables || []).reduce(
    (sum, r) =>
      sum +
      (r.phase === "open"
        ? r.reviewers.length - r.reviews.length + 2
        : Number(r.phase === "offered")),
    0,
  );
  if (room.messages.length + reserved > 1000)
    fail(
      "This room needs space for pending Roundtable replies. Close an open review or use a new project room.",
    );
}

export function roundtableParticipants(room) {
  return (room.roundtables || [])
    .filter((r) => r.phase !== "closed")
    .flatMap((r) => [r.openedBy, ...r.reviewers]);
}

export function changeRoundtable(room, command, value, at, stale, pool = {}) {
  const { agent, roundId } = value;
  const rounds = (room.roundtables ??= []);
  const round = rounds.find((r) => r.roundId === roundId);
  function send(to, kind, text, replyTo = "") {
    room.messages.push({
      project: room.project,
      agent,
      to,
      kind,
      text,
      replyTo,
      roundtableId: roundId,
      attention: kind === "question" || kind === "handoff" ? "action" : "fyi",
      requestId: randomUUID(),
      id: randomUUID(),
      sequence: (room.messages.at(-1)?.sequence || 0) + 1,
      at,
      acknowledgedAt: "",
      resolvedAt: "",
      resolvedBy: "",
    });
  }
  const action = (m) => m.roundtableId === roundId && m.attention === "action" && !m.resolvedAt;
  function finish(m) {
    if (!m) fail("The review request is missing. Refresh the board before continuing.");
    Object.assign(m, { resolvedBy: agent, resolvedAt: at });
    return m.id;
  }
  if (command === "roundtable-start") {
    const { question, plan } = value;
    const audience = value.reviewers ? "selected" : "all";
    if (round) {
      if (
        round.openedBy === agent &&
        round.question === question &&
        round.plan === plan &&
        round.audience === audience &&
        (!value.reviewers || JSON.stringify(round.reviewers) === JSON.stringify(value.reviewers))
      )
        return;
      fail("This Roundtable ID is in use. Read it or start a new review with a fresh ID.");
    }
    const peers = room.members.filter((m) => canReview(m, agent));
    const { automaticReviewers = [], interactiveAliases = [] } = pool;
    const reviewers = value.reviewers ?? [
      ...peers
        .filter(
          (m) =>
            m.state !== "blocked" &&
            !stale.includes(m.agent) &&
            !interactiveAliases.includes(m.agent),
        )
        .map((m) => m.agent),
      ...automaticReviewers,
    ];
    if (reviewers.length > 99) fail("Select at most 99 reviewers.");
    if (
      !reviewers.length ||
      reviewers.some(
        (name) => !automaticReviewers.includes(name) && !peers.some((m) => m.agent === name),
      )
    )
      fail("Choose an available automatic reviewer or ask a reviewer to check in first.");
    const automatic = reviewers
      .filter((name) => automaticReviewers.includes(name))
      .map((name) => ({
        agent: name,
        status: "queued",
        model: pool.automaticModels.find((item) => item.agent === name).model,
      }));
    rounds.push({
      roundId,
      openedBy: agent,
      openedAt: at,
      question,
      plan,
      audience,
      reviewers,
      ...(automatic.length ? { automatic } : {}),
      reviews: [],
      phase: "open",
      revision: 1,
      lead: agent,
    });
    for (const peer of reviewers)
      send(
        peer,
        "question",
        `Roundtable ${roundId} · Read the plan with team_get_roundtable. Submit your own verdict, reasoning and recommendation via team_review_roundtable. Review only.\n${question}`,
      );
    return;
  }
  if (!round) fail("Choose a Roundtable in this project.", 404);
  const { reviews, openedBy, choice } = round;
  if (command === "roundtable-review") {
    if (!round.reviewers.includes(agent)) fail("Only invited reviewers can respond.", 403);
    const { verdict, rationale, recommendation } = value;
    const previous = reviews.find((r) => r.agent === agent);
    if (previous) {
      if (
        previous.verdict === verdict &&
        previous.rationale === rationale &&
        previous.recommendation === recommendation
      )
        return;
      fail("Your review is already recorded. Share any correction with the lead.");
    }
    if (round.phase !== "open") fail("This review has ended. Read the decision.");
    const invite = room.messages.find((m) => action(m) && m.to === agent && m.kind === "question");
    reviews.push({ agent, verdict, rationale, recommendation, at });
    send(
      openedBy,
      "update",
      `Roundtable ${roundId} · ${verdict}. ${recommendation}\nRead all views with team_get_roundtable.`,
      finish(invite),
    );
  } else if (command === "roundtable-choose") {
    if (agent !== openedBy && agent !== "human")
      fail("Only the project owner or opener can record the next step.", 403);
    const { lead, nextStep, revision } = value;
    if (
      choice?.revision === revision &&
      choice.agent === agent &&
      choice.lead === lead &&
      choice.nextStep === nextStep
    )
      return;
    if (round.phase === "closed" || revision !== round.revision)
      fail("This Roundtable changed. Read the latest reviews before choosing.");
    if (lead !== openedBy && !reviews.some((r) => r.agent === lead))
      fail("Choose the opener or an agent who reviewed this plan.");
    room.messages.filter(action).forEach(finish);
    for (const seat of round.automatic || []) {
      if (seat.agent === lead) {
        const enabled = pool.automaticModels?.some(m => m.agent === lead && m.model === seat.model);
        if (!enabled) fail("That automatic reviewer is no longer available. Choose another lead.");
        seat.status = "queued";
      }
      else if (["queued", "running", "held"].includes(seat.status)) seat.status = "cancelled";
    }
    round.choice = { agent, lead, revision, nextStep };
    if (lead === openedBy) {
      round.phase = "closed";
      send(
        agent === openedBy ? "" : openedBy,
        "decision",
        `Roundtable ${roundId} · ${lead} continues. ${nextStep}`,
      );
    } else {
      round.phase = "offered";
      send(
        lead,
        "handoff",
        `Roundtable ${roundId} · Read the plan and reviews with team_get_roundtable. Use team_accept_roundtable to take the discussion lead. No work permissions transfer.\n${nextStep}`,
      );
    }
  } else {
    if (round.acceptedAt && round.lead === agent && round.revision === value.revision + 1) return;
    if (round.phase !== "offered" || round.revision !== value.revision)
      fail("This offer is no longer current. Read the latest Roundtable.");
    if (choice.lead !== agent) fail("Only the selected reviewer can accept the lead.", 403);
    const offer = room.messages.find((m) => action(m) && m.to === agent && m.kind === "handoff");
    Object.assign(round, { lead: agent, phase: "closed", acceptedAt: at });
    send(
      openedBy,
      "update",
      `Roundtable ${roundId} · ${agent} accepted the lead. ${choice.nextStep}`,
      finish(offer),
    );
  }
  round.revision++;
}
