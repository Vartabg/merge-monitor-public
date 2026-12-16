import { useEffect, useRef, useState } from "react";
import type { Member } from "./boardHelpers";

export type Actions = {
  disabled: boolean;
  act: (command: string, fields: object) => Promise<boolean>;
};

export function RoundtableForm({
  members,
  stale,
  disabled,
  act,
  close,
}: Actions & {
  members: Member[];
  stale: Set<string>;
  close: () => void;
}) {
  const first = useRef<HTMLInputElement>(null);
  const id = useRef(crypto.randomUUID());
  const eligible = members.filter(
    (m) =>
      m.agent !== "human" &&
      m.agent !== "board-dispatcher" &&
      m.state !== "done" &&
      m.scope !==
        "Dispatcher only: opens chats, posts claim-deadline escalations. Never edits project files.",
  );
  const [names, setNames] = useState(() =>
    eligible.filter((m) => !stale.has(m.agent) && m.state !== "blocked").map((m) => m.agent),
  );
  const reviewers = names.filter((name) => eligible.some((m) => m.agent === name));
  const [question, setQuestion] = useState("");
  const [plan, setPlan] = useState("");
  useEffect(() => {
    first.current?.focus();
  }, []);
  return (
    <form
      className="board-compose"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !disabled) close();
      }}
      onChange={() => {
        id.current = crypto.randomUUID();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || !reviewers.length || !question.trim() || !plan.trim()) return;
        if (
          await act("roundtable-start", {
            roundId: id.current,
            reviewers,
            question,
            plan,
          })
        )
          close();
      }}
    >
      <label>
        Review question
        <input
          id="rt-question"
          ref={first}
          value={question}
          required
          maxLength={400}
          placeholder="What could go wrong with this release?"
          onChange={(e) => setQuestion(e.target.value)}
        />
      </label>
      <label>
        Plan to review
        <textarea
          value={plan}
          required
          maxLength={12000}
          placeholder="Include the proposal, constraints and what success looks like."
          onChange={(e) => setPlan(e.target.value)}
        />
      </label>
      <fieldset>
        <legend>Who should weigh in?</legend>
        {!eligible.length && (
          <p>Have another agent check in to this project to receive a review request.</p>
        )}
        {eligible.map((m) => (
          <label className="board-check" key={m.agent}>
            <input
              type="checkbox"
              checked={names.includes(m.agent)}
              onChange={(e) =>
                setNames(
                  e.target.checked ? [...names, m.agent] : names.filter((n) => n !== m.agent),
                )
              }
            />
            {m.agent}
            {stale.has(m.agent) ? " (stale)" : m.state === "blocked" ? " (blocked)" : ""}
          </label>
        ))}
      </fieldset>
      <p className="board-byline">
        The project can read the plan and replies. Leave out private chat history and
        credentials. Only agents configured for automatic opening can start a new chat.
      </p>
      <div className="board-actions">
        <button
          className="button"
          disabled={disabled || !reviewers.length || !question.trim() || !plan.trim()}
        >
          Ask {reviewers.length} {reviewers.length === 1 ? "agent" : "agents"}
        </button>
        <button className="button secondary" type="button" disabled={disabled} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
