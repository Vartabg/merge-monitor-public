import { reviewerName } from "./boardHelpers";
import type { Round } from "./RoundtableChoice";

export function AutomaticProgress({ round }: { round: Round }) {
  if (round.phase === "closed" || !round.automatic) return null;
  const pending = round.automatic.filter(
    (s) =>
      (round.phase === "open" || s.agent === round.choice?.lead) &&
      s.status !== "cancelled" &&
      s.status !== "replied",
  );
  if (!pending.length) return null;
  const description = {
    queued: "Queued",
    running: round.phase === "open" ? "Reviewing" : "Considering the handoff",
    held: "Waiting for disk space",
    failed:
      round.phase === "open"
        ? "No review received"
        : "Handoff not accepted. Choose again or keep the lead.",
    cancelled: "",
    replied: "",
  };
  return (
    <ul className="rt-automatic" aria-label="Automatic replies">
      {pending.map(({ agent, status }) => (
        <li key={agent}>
          {reviewerName(agent)} · {description[status]}
        </li>
      ))}
    </ul>
  );
}
