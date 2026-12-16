import { realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { geminiReviewer } from "./review-config.mjs";

const customizations = [
  "memory",
  "global_rules",
  "workflows",
  "customizations",
  "mcp.json",
  "skills",
  "plugins",
  "commands",
  "rules",
  "agents",
  "hooks",
  "hooks.json",
  "GROK.md",
  "AGENTS.md",
  "GEMINI.md",
  "mcp_config.json",
  "settings.json",
  "knowledge",
  "memories",
  "global_workflows",
  "config.toml",
];
const personal = [
  ".gemini/GEMINI.md",
  "AGENTS.md",
  "GROK.md",
  "CLAUDE.md",
  ".claude",
  ".cursor",
  ".codex",
  ".agents",
  "Documents",
  "Downloads",
  "Desktop",
  ".config/merge-monitor",
  ".local/share/merge-monitor",
];

function subpaths(paths) {
  return paths
    .map((path) => {
      if (!isAbsolute(path) || [...path].some((c) => c.charCodeAt(0) < 32))
        throw new Error("Invalid sandbox path.");
      return "(subpath " + JSON.stringify(path) + ")";
    })
    .join(" ");
}

export async function isolateReview(agent, spec, projects) {
  const google = geminiReviewer(agent);
  if (!google && agent !== "auto-grok") return spec;
  if (process.platform !== "darwin") throw new Error("Review sandbox unavailable.");
  const home = spec.env.HOME;
  const binary = await realpath(spec.file);
  const executable = "(literal " + JSON.stringify(binary) + ")";
  const roots = (google ? [".gemini/antigravity-cli", ".gemini/antigravity"] : [".grok"]).map(
    (dir) => join(home, dir),
  );
  const hidden = roots.flatMap((root) => customizations.map((name) => join(root, name)));
  if (google) hidden.push(...personal.map((name) => join(home, name)));
  for (const path of projects) {
    hidden.push(path);
    // Protect both forms of a configured checkout, including symlinked paths.
    try {
      const target = await realpath(path);
      if (target !== path) hidden.push(target);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  // Additional startup isolation for trusted signed-in clients. Antigravity needs
  // system utilities for native login. Its own command and file tools are denied.
  const profile = [
    "(version 1)",
    "(allow default)",
    "(deny process-exec)",
    google ? '(allow process-exec (subpath "/usr/bin"))' : "",
    "(allow process-exec " + executable + ")",
    google ? "" : "(deny file-read* file-write* " + subpaths([home]) + ")",
    "(allow file-read* " + executable + ")",
    "(allow file-read* file-write* " + subpaths(roots) + ")",
    "(deny file-read* file-write* (with errno ENOENT) " + subpaths(hidden) + ")",
  ].join("\n");
  return { ...spec, file: "/usr/bin/sandbox-exec", args: ["-p", profile, binary, ...spec.args] };
}
