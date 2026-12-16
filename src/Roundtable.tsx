import { useRef, useState } from "react";
import { formatDate, person, reviewerName } from "./boardHelpers";
import type { Report } from "./boardHelpers";
import { RoundtableForm } from "./RoundtableForm";
import type { Actions, Audience } from "./RoundtableForm";
import { AutomaticProgress } from "./AutomaticProgress";
import { RoundtableChoice } from "./RoundtableChoice";
import type { Draft, Round } from "./RoundtableChoice";
import "./styles/roundtable.css";

const verdicts = { support: "Support", revise: "Revise", block: "Block" };

function Review({
  round: r,
  disabled,
  act,
  expanded,
}: Actions & { round: Round; expanded: boolean }) {
  const [draft, setDraft] = useState<Draft>();
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLElement>(null);
  const missing = r.reviewers.filter((name) => !r.reviews.some((x) => x.agent === name));
  const waiting = missing.filter((name) => !r.automatic?.some((s) => s.agent === name));
  const failed = r.automatic?.some((s) => s.agent === r.choice?.lead && s.status === "failed");
  const open = r.phase === "open";
  const closed = r.phase === "closed";
  function choose(button: HTMLButtonElement, lead: string, nextStep: string) {
    trigger.current = button;
    setDraft({ lead, nextStep, revision: r.revision });
  }
  const keep = r.openedBy === "human" ? "Keep the lead" : "Keep " + r.openedBy + " as lead";
  return (
    <details className="rt-review" open={expanded || !!draft}>
      <summary id={"round-" + r.roundId} ref={heading}>
        <span>{r.question}</span>
        <span className="rt-tally">
          {closed
            ? "Closed"
            : open
              ? r.reviews.length + " of " + r.reviewers.length + " replies"
              : failed
                ? "Handoff unanswered"
                : "Handoff pending"}
        </span>
      </summary>
      <div className="rt-body">
        <p className="board-byline">
          Opened by {person(r.openedBy)} · {formatDate(r.openedAt)}
        </p>
        <p className="rt-plan">{r.plan}</p>
        <div role="status" className="rt-progress">
          <AutomaticProgress round={r} />
          {(open ? waiting : missing).length > 0 && (
            <p>
              {open ? "Waiting for " : "No reply from "}
              {(open ? waiting : missing).map(reviewerName).join(", ")}
            </p>
          )}
          {open && !missing.length && <p>All reviewers have responded.</p>}
          {r.phase === "offered" && (
            <p>
              {!failed && <>Waiting for {reviewerName(r.choice?.lead || "")} to accept. </>}
              {r.openedBy === "human" ? "You still lead." : r.openedBy + " still leads."}
            </p>
          )}
          {closed && (
            <p>
              {r.acceptedAt
                ? reviewerName(r.lead) + " accepted the lead."
                : r.lead === "human"
                  ? "You kept the lead."
                  : r.lead + " kept the lead."}
            </p>
          )}
          {r.proposal && (
            <p className="rt-plan">
              <strong>{reviewerName(r.lead)} proposes</strong> · {r.proposal}
            </p>
          )}
          {r.choice && (
            <p className="rt-plan">
              <strong>Next step</strong> · {r.choice.nextStep}
            </p>
          )}
        </div>
        <ul className="rt-views">
          {r.reviews.map((review) => (
            <li key={review.agent}>
              <div>
                <strong>{reviewerName(review.agent)}</strong>
                <span className={"rt-verdict rt-" + review.verdict}>
                  {verdicts[review.verdict]}
                </span>
                {r.automatic?.find((s) => s.agent === review.agent) && (
                  <div className="board-byline">
                    {r.automatic.find((s) => s.agent === review.agent)?.model}
                  </div>
                )}
              </div>
              <div>
                <p className="rt-recommendation">{review.recommendation}</p>
                <p className="rt-reason">{review.rationale}</p>
                {!closed && (failed || r.choice?.lead !== review.agent) && (
                  <button
                    className="rt-pick"
                    type="button"
                    disabled={disabled}
                    onClick={(e) => choose(e.currentTarget, review.agent, review.recommendation)}
                  >
                    Continue with {reviewerName(review.agent)}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {!closed && (
          <button
            type="button"
            className="button secondary"
            disabled={disabled}
            onClick={(e) => choose(e.currentTarget, r.openedBy, r.choice?.nextStep || "")}
          >
            {keep}
          </button>
        )}
        {!closed && draft && (
          <RoundtableChoice
            key={draft.lead}
            round={r}
            draft={draft}
            act={act}
            disabled={disabled}
            close={() => {
              setDraft(undefined);
              (trigger.current?.isConnected ? trigger.current : heading.current)?.focus();
            }}
          />
        )}
      </div>
    </details>
  );
}

export function Roundtable({
  room,
  automatic,
  models,
  aliases,
  stale,
  disabled,
  act,
}: Actions & Audience & { room: Report["room"]; stale: Set<string> }) {
  const [composing, setComposing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const rounds = [...(room.roundtables || [])].reverse();
  return (
    <section className="roundtable" aria-labelledby="rt-heading">
      <div className="board-section-head">
        <h2 id="rt-heading">Roundtable</h2>
        <button
          type="button"
          className="button"
          ref={trigger}
          disabled={disabled}
          onClick={() => {
            if (composing) document.getElementById("rt-question")?.focus();
            else setComposing(true);
          }}
          aria-expanded={composing}
        >
          Start a Roundtable
        </button>
      </div>
      {!rounds.length && !composing && (
        <p>
          Ask your lead agent to “Call a Roundtable on this plan.” Compare the replies here and
          choose who takes the next step.
        </p>
      )}
      {composing && (
        <RoundtableForm
          members={room.members}
          automatic={automatic}
          aliases={aliases}
          models={models}
          stale={stale}
          act={act}
          disabled={disabled}
          close={() => {
            setComposing(false);
            trigger.current?.focus();
          }}
        />
      )}
      {rounds.map((round, index) => (
        <Review
          key={round.roundId}
          round={round}
          act={act}
          disabled={disabled}
          expanded={index === 0}
        />
      ))}
    </section>
  );
}
