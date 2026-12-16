import { changeRoundtable } from "./roundtable.mjs";

// Match the still-open invitation, not just the round or lead. A replacement
// offer, even to the same reviewer, has a different server-generated ID.
function* invitations(state) {
  for (const room of state.rooms) {
    for (const round of room.roundtables || []) {
      if (round.phase === "closed") continue;
      for (const seat of round.automatic || []) {
        if (!["queued", "held", "running"].includes(seat.status)) continue;
        const handoff = round.phase === "offered";
        if (handoff && round.choice.lead !== seat.agent) continue;
        const action = room.messages.find(
          (m) =>
            m.roundtableId === round.roundId &&
            m.to === seat.agent &&
            !m.resolvedAt &&
            m.kind === (handoff ? "handoff" : "question"),
        );
        if (action) yield { room, round, seat, action };
      }
    }
  }
}

export function pendingReviews(state) {
  return Array.from(invitations(state), ({ room, round, seat, action }) => ({
    project: room.project,
    roundId: round.roundId,
    agent: seat.agent,
    messageId: action.id,
    model: seat.model,
    status: seat.status,
    question: round.question,
    plan: round.plan,
    ...(action.kind === "handoff"
      ? {
          reviews: round.reviews.map(({ agent, verdict, rationale, recommendation }) => ({
            agent,
            verdict,
            rationale,
            recommendation,
          })),
          nextStep: round.choice.nextStep,
        }
      : {}),
  }));
}

export function transition(state, job, status, result, now, validate) {
  for (const { room, round, seat, action } of invitations(state)) {
    const { project, roundId, agent, messageId } = job;
    if (
      room.project !== project ||
      round.roundId !== roundId ||
      seat.agent !== agent ||
      action.id !== messageId
    )
      continue;
    if (status === seat.status) return false;
    const running = seat.status === "running";
    if (status === "replied") {
      if (!running) return false;
      const key = { project, roundId, agent };
      if (action.kind === "handoff") {
        validate("AutomaticAcceptance", result);
        changeRoundtable(room, "roundtable-accept", { ...key, revision: round.revision }, now());
        round.proposal = result.proposal;
      } else {
        if (Object.keys(key).some((field) => Object.hasOwn(result, field)))
          throw new Error("Reviewer cannot set the invitation identity.");
        const value = { ...result, ...key };
        validate("RoundtableReview", value);
        changeRoundtable(room, "roundtable-review", value, now());
      }
    } else {
      if (status !== "failed" && (running || !["held", "running"].includes(status))) return false;
      round.revision++;
    }
    seat.status = status;
    return true;
  }
  return false;
}
