import { useEffect, useRef, useState } from "react";
import { reviewerName } from "./boardHelpers";
import type { components } from "./api.generated";
import type { Actions } from "./RoundtableForm";

export type Round = components["schemas"]["Roundtable"];
export type Draft = { lead: string; nextStep: string; revision: number };

export function RoundtableChoice({
  draft,
  round,
  act,
  disabled,
  close,
}: Actions & {
  draft: Draft;
  round: Round;
  close: () => void;
}) {
  const [nextStep, setNextStep] = useState(draft.nextStep);
  const [revision, setRevision] = useState(draft.revision);
  const field = useRef<HTMLTextAreaElement>(null);
  const changed = revision !== round.revision;
  const keeping = draft.lead === round.openedBy;
  useEffect(() => {
    field.current?.focus();
  }, []);
  return (
    <form
      className="board-compose"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !disabled) close();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || changed || !nextStep.trim()) return;
        if (
          await act("roundtable-choose", {
            roundId: round.roundId,
            lead: draft.lead,
            nextStep,
            revision,
          })
        )
          close();
      }}
    >
      <label>
        Next step
        <textarea
          ref={field}
          required
          maxLength={1600}
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
        />
      </label>
      {changed && (
        <p role="status">
          This Roundtable changed. Check the replies above before continuing.{" "}
          <button
            type="button"
            className="button secondary"
            onClick={() => setRevision(round.revision)}
          >
            Use latest reviews
          </button>
        </p>
      )}
      <p className="board-byline">
        {round.phase === "offered"
          ? "This replaces the pending offer. "
          : "This ends the review, including unanswered invitations. "}
        {!keeping &&
          "The reviewer gets the full discussion and must accept before the lead changes."}
      </p>
      <div className="board-actions">
        <button className="button" disabled={disabled || changed || !nextStep.trim()}>
          {keeping ? "Save next step" : "Offer lead to " + reviewerName(draft.lead)}
        </button>
        <button type="button" className="button secondary" disabled={disabled} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
