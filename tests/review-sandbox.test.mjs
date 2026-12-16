import { it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isolateReview } from "../scripts/review-sandbox.mjs";

const check = `
  const { readFileSync } = require("node:fs");
  const { spawnSync } = require("node:child_process");
  let readable = false;
  try { readable = readFileSync(process.argv[1], "utf8") === "sample" } catch {}
  const child = spawnSync("/bin/echo", ["sample"]);
  console.log(JSON.stringify([readable, child.status === 0]));
`;
function probe({ file, args, env, cwd }) {
  const run = spawnSync(file, args, { cwd, env, encoding: "utf8", timeout: 3000 });
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout);
}

it.skipIf(process.platform !== "darwin")(
  "blocks repository files and shell helpers before sending any prompt",
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), "review-sandbox-"));
    try {
      const marker = join(cwd, "marker");
      await writeFile(marker, "sample", { flag: "wx", mode: 0o600 });
      const spec = {
        file: process.execPath,
        args: ["-e", check, marker],
        env: { HOME: join(cwd, "home") },
        cwd: tmpdir(),
      };
      expect(probe(spec)).toEqual([true, true]);
      for (const agent of ["auto-grok", "auto-gemini-carbon", "auto-gemini-hydrogen"]) {
        const wrapped = await isolateReview(agent, spec, [cwd]);
        expect(wrapped.file).toBe("/usr/bin/sandbox-exec");
        expect(probe(wrapped)).toEqual([false, false]);
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
