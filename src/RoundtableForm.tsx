import { useEffect, useRef, useState } from "react";
import { reviewerName } from "./boardHelpers";
import type { Member } from "./boardHelpers";

export type Actions = {
  disabled: boolean;
  act: (command: string, fields: object) => Promise<boolean>;
};

export type Audience = {
  automatic?: string[];
  aliases?: string[];
  models?: { agent: string; model: string }[];
};

export function RoundtableForm({
  members,
  automatic = [],
  aliases = [],
  models = [],
  stale,
  disabled,
  act,
  close,
}: Actions &
  Audience & {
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
  const [names, setNames] = useState(() => [
    ...automatic,
    ...eligible
      .filter((m) => !stale.has(m.agent) && m.state !== "blocked" && !aliases.includes(m.agent))
      .map((m) => m.agent),
  ]);
  const candidates = [...automatic.map((agent) => ({ agent, state: "automatic" })), ...eligible];
  const reviewers = names.filter((name) => candidates.some((m) => m.agent === name));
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
        {automatic.length > 0 && (
          <p className="board-byline">
            Automatic reviewers reply here without an open chat. Sending this question and
            plan to their providers may use account quota.
          </p>
        )}
        {!candidates.length && (
          <p>Have another agent check in to this project to receive a review request.</p>
        )}
        {candidates.map((m) => (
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
            <span>
              {reviewerName(m.agent)}
              {m.state === "automatic" ? (
                <>
                  {" · Automatic"}
                  <span className="board-byline rt-model">
                    {models.find((entry) => entry.agent === m.agent)?.model}
                  </span>
                </>
              ) : aliases.includes(m.agent) ? " (chat)" : ""}
            </span>
            {stale.has(m.agent) ? " (stale)" : m.state === "blocked" ? " (blocked)" : ""}
          </label>
        ))}
      </fieldset>
      <p className="board-byline">
        The project can read the plan and replies. Leave out private chat history and credentials.
        Selecting a reviewer to lead also shares the replies and next step.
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
