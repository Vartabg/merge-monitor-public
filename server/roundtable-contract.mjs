export const roundtableCommands = {
  "roundtable-start": "RoundtableStart",
  "roundtable-review": "RoundtableReview",
  "roundtable-choose": "RoundtableChoose",
  "roundtable-accept": "RoundtableAccept",
};

export function roundtableSchemas({ object, text, id, uuid, list, ref }) {
  const key = { project: id, roundId: uuid };
  const actor = { ...key, agent: id };
  const revision = { type: "integer", minimum: 1 };
  const requiredText = (size) => ({ ...text(size, 1), pattern: "\\S" });
  const question = requiredText(400);
  const plan = requiredText(12000);
  const reviewers = { ...list(id, 99), minItems: 1, uniqueItems: true };
  const feedback = {
    verdict: { type: "string", enum: ["support", "revise", "block"] },
    rationale: requiredText(1800),
    recommendation: requiredText(1200),
  };
  const selection = {
    agent: id,
    revision,
    lead: id,
    nextStep: requiredText(1600),
  };
  const waitSeconds = { type: "integer", minimum: 1, maximum: 50 };
  return {
    RoundtableInbox: object({ project: id, agent: id }, { waitSeconds }),
    RoundtableRead: object(key, {
      briefOnly: { type: "boolean" },
      afterRevision: revision,
      waitSeconds,
    }),
    RoundtableStart: object({ ...actor, question, plan }, { reviewers }),
    RoundtableReview: object({ ...actor, ...feedback }),
    RoundtableChoose: object({ ...key, ...selection }),
    RoundtableAccept: object({ ...actor, revision }),
    RoundtableFeedback: object({ agent: id, ...feedback, at: text(40, 1) }),
    AutomaticAcceptance: object({
      accept: { type: "boolean", const: true },
      proposal: requiredText(1600),
    }),
    Roundtable: object(
      {
        roundId: uuid,
        openedBy: id,
        openedAt: text(40, 1),
        question,
        plan,
        audience: { type: "string", enum: ["all", "selected"] },
        reviewers,
        reviews: list(ref("RoundtableFeedback"), 99),
        phase: { type: "string", enum: ["open", "offered", "closed"] },
        revision,
        lead: id,
      },
      {
        choice: object(selection),
        acceptedAt: text(40, 1),
        proposal: requiredText(1600),
        automatic: list(
          object({
            agent: id,
            model: text(100, 1),
            status: {
              type: "string",
              enum: ["queued", "running", "held", "failed", "replied", "cancelled"],
            },
          }),
          99,
        ),
      },
    ),
  };
}
