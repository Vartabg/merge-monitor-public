import { z } from "zod";

const unique = (item) =>
  z
    .array(item)
    .min(1)
    .max(100)
    .refine((items) => new Set(items).size === items.length);
const reviewerIds = [
  "muse",
  "opencode",
  "codex",
  "qwen",
  "claude",
  "grok",
  "gemini-hydrogen",
  "gemini-carbon",
];
const automaticReviews = z.strictObject({
  projects: unique(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/)),
  reviewers: unique(z.enum(reviewerIds)),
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

export const reservedReviewer = (name) =>
  typeof name === "string" && reviewerIds.some((id) => "auto-" + id === name.toLowerCase());
export const geminiReviewer = (agent) =>
  agent === "auto-gemini-hydrogen" || agent === "auto-gemini-carbon";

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
    case "auto-claude":
      return "claude-haiku-4-5-20251001";
    case "auto-grok":
      return "grok-4.7-build";
    case "auto-gemini-hydrogen":
      return "gemini-4-hydrogen-high";
    case "auto-gemini-carbon":
      return "gemini-4-carbon-high";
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
  const googleLead = names.some((name) => ["agy", "antigravity", "gemini"].includes(name));
  const knownModel = names.includes("carbon") || names.includes("hydrogen");
  const automaticReviewers = pool.reviewers
    .filter((id) => {
      if (id === lead || names.includes(id)) return false;
      if (googleLead && geminiReviewer("auto-" + id))
        return knownModel && !names.includes(id.split("-")[1]);
      return true;
    })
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
