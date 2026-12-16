import { z } from "zod";

const unique = (item) =>
  z
    .array(item)
    .min(1)
    .max(100)
    .refine((items) => new Set(items).size === items.length);
const automaticReviews = z.strictObject({
  projects: unique(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/)),
  reviewers: unique(z.enum(["muse", "opencode", "codex", "qwen"])),
  minFreeDiskGiB: z.number().int().min(5).max(500).default(50),
  openCodeModel: z.enum(["ollama/qwen3:14b", "ollama/kimi-k3:cloud"]).optional(),
  codexModel: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/)
    .optional(),
});

export function reviewConfig(input) {
  if (input === undefined) return {};
  const result = automaticReviews.safeParse(input);
  if (!result.success) throw new Error("Invalid automaticReviews configuration.");
  return { automaticReviews: result.data };
}

export const reservedReviewer = (name) => /^auto-(muse|opencode|codex|qwen)$/i.test(name);

export function reviewerModel(pool, agent) {
  switch (agent) {
    case "auto-muse":
      return "muse-spark-1.3-contributor";
    case "auto-codex":
      return pool.codexModel || "Codex CLI default";
    case "auto-opencode":
      return pool.openCodeModel || "OpenCode default";
    case "auto-qwen":
      return "qwen3:14b";
  }
}

export function reviewAudience(dispatch, project, agent) {
  const pool = dispatch?.automaticReviews;
  if (!pool?.projects.includes(project)) return {};
  const aliases = dispatch.agents.filter(
    (a) => a.project === project && pool.reviewers.includes(a.harness),
  );
  const lead = aliases.find((a) => a.boardAgent === agent)?.harness;
  const names = agent.toLowerCase().split(/[-._]/);
  const automaticReviewers = pool.reviewers
    .filter((id) => id !== lead && !names.includes(id))
    .map((id) => "auto-" + id);
  return {
    automaticReviewers,
    automaticModels: automaticReviewers.map((agent) => ({
      agent,
      model: reviewerModel(pool, agent),
    })),
    interactiveAliases: aliases.map((a) => a.boardAgent),
  };
}
