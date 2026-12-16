import { afterEach, expect, it } from "vitest";
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { repository } from "./fixtures.mjs";
import { DEFAULT_SERVICE_LABEL } from "../scripts/service-env.mjs";

const SAMPLE_USER = "alice";
const SAMPLE_HOME = ["", "Users", SAMPLE_USER].join("/");
const SAMPLE_REPO_PATH = [SAMPLE_HOME, "code", "merge-monitor"].join("/");

const fixtures = [];
afterEach(async () => { await Promise.all(fixtures.splice(0).map((f) => f.cleanup())); });
async function candidate() {
  const f = await repository();
  fixtures.push(f);
  const put = async (path, body) => { await mkdir(dirname(join(f.path, path)), { recursive: true }); await writeFile(join(f.path, path), body); };
  await put("scripts/export-public.mjs", await readFile(new URL("../scripts/export-public.mjs", import.meta.url)));
  await put("package.json", JSON.stringify({ name: "fixture", private: true }));
  await put("package-lock.json", JSON.stringify({ packages: { "": {} } }));
  await put("dispatch.config.example.json", JSON.stringify({ agents: [{ boardAgent: "op-helper", project: "example", harness: "opencode", cwd: "/Users/you/code/your-project" }] }));
  await put("docs/public-release/LICENSE.txt", "MIT License\nFixture for export tests.\n");
  for (const file of ["README.md", "CONTRIBUTING.md", "SECURITY.md"]) await put(`docs/public-release/${file}`, "Public documentation\n");
  await put("docs/openapi.json", "{}\n");
  await put("src/demo.ts", "export const demo = true;\n");
  await put("monitor.config.json", JSON.stringify({ path: "/private/local/project" }));
  await put("roundtable.config.example.json", JSON.stringify({ automaticReviews: { projects: ["example"], reviewers: ["qwen"] } }));
  await put("roundtable.config.json", "Private configuration");
  await put("docs/ROUNDTABLE.md", "Roundtable walkthrough");
  await put("docs/assets/roundtable-setup.png", "fixture");
  await put("docs/plans/private.md", "Private plan marker\n");
  await put("docs/public-release/RELEASE-PLAN.md", "PRIVATE_RELEASE_PLAN_MARKER\n");
  await put("docs/public-release/future-internal-note.md", "PRIVATE_FUTURE_NOTE_MARKER\n");
  await put("docs/TEAM_WORKERS.md", "Public connected-agent instructions\n");
  await put("docs/TEAM_BOARD.md", `node ${SAMPLE_REPO_PATH}/scripts/board-mcp.mjs\n`);
  await put("docs/TEAM_DISPATCH.md", `Dispatcher docs for ${SAMPLE_REPO_PATH}\n`);
  await put("docs/SAVED_DECISIONS.md", "Public decision search instructions\n");
  await put(".env", "PRIVATE_TEST_MARKER=example\n");
  f.git(["add", "."]);
  f.git(["commit", "-m", "release fixture"]);
  const bin = join(f.root, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "gitleaks"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const run = (output) => execFileSync(process.execPath, [join(f.path, "scripts/export-public.mjs"), output], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdio: "pipe" });
  return { ...f, put, bin, run, output: join(f.root, "candidate") };
}

it("exports committed allowlisted files with hashes, excluding private config, plans and history", async () => {
  const f = await candidate();
  f.run(f.output);
  const manifest = JSON.parse(await readFile(join(f.output, "RELEASE-MANIFEST.json"), "utf8"));
  expect(manifest.sourceCommit).toBe(f.git(["rev-parse", "HEAD"]));
  expect(manifest.includesGitHistory).toBe(false);
  expect(await readdir(f.output)).not.toContain(".git");
  expect(await readdir(f.output)).not.toContain(".env");
  await expect(stat(join(f.output, "monitor.config.json"))).rejects.toThrow();
  await expect(stat(join(f.output, "roundtable.config.json"))).rejects.toThrow();
  expect(await readFile(join(f.output, "roundtable.config.example.json"), "utf8")).toContain("qwen");
  expect(await readFile(join(f.output, "docs/ROUNDTABLE.md"), "utf8")).toContain("Roundtable walkthrough");
  expect(await readFile(join(f.output, "docs/assets/roundtable-setup.png"), "utf8")).toBe("fixture");
  expect(await readFile(join(f.output, "monitor.config.example.json"), "utf8")).not.toContain("/private/local/project");
  expect(await readFile(join(f.output, "dispatch.config.example.json"), "utf8")).toContain("/Users/you/code/your-project");
  expect(await readFile(join(f.output, ".gitignore"), "utf8")).toContain("dispatch.config.json");
  await expect(stat(join(f.output, "docs/plans/private.md"))).rejects.toThrow();
  await expect(stat(join(f.output, "docs/public-release/RELEASE-PLAN.md"))).rejects.toThrow();
  await expect(stat(join(f.output, "docs/public-release/future-internal-note.md"))).rejects.toThrow();
  expect(await readFile(join(f.output, "docs/TEAM_WORKERS.md"), "utf8")).toContain("connected-agent");
  expect(await readFile(join(f.output, "docs/TEAM_BOARD.md"), "utf8")).toContain("/absolute/path/to/merge-monitor/");
  expect(await readFile(join(f.output, "docs/TEAM_BOARD.md"), "utf8")).not.toContain(SAMPLE_HOME);
  expect(await readFile(join(f.output, "docs/TEAM_DISPATCH.md"), "utf8")).toContain("/absolute/path/to/merge-monitor");
  expect(await readFile(join(f.output, "docs/TEAM_DISPATCH.md"), "utf8")).not.toContain(SAMPLE_HOME);
  for (const { path, sha256 } of manifest.files) expect(createHash("sha256").update(await readFile(join(f.output, path))).digest("hex")).toBe(sha256);
  expect(JSON.parse(await readFile(join(f.output, "package.json"), "utf8")).license).toBe("MIT");
});

it("refuses export when source or test files contain an unredacted personal path", async () => {
  const f = await candidate();
  await f.put("src/leak.ts", `export const leaked = "${SAMPLE_HOME}/secrets";\n`);
  f.git(["add", "src/leak.ts"]);
  f.git(["commit", "-m", "add leak fixture"]);
  expect(() => f.run(f.output)).toThrow(/personal path or username/);
  await expect(stat(f.output)).rejects.toThrow();
});

it("refuses dirty sources and an existing destination without altering either", async () => {
  const f = await candidate();
  await f.put("src/demo.ts", "uncommitted change\n");
  expect(() => f.run(f.output)).toThrow();
  await expect(stat(f.output)).rejects.toThrow();
  f.git(["add", "."]); f.git(["commit", "-m", "update fixture"]);
  await mkdir(f.output); await writeFile(join(f.output, "keep.txt"), "keep\n");
  expect(() => f.run(f.output)).toThrow();
  expect(await readFile(join(f.output, "keep.txt"), "utf8")).toBe("keep\n");
});

it("removes only its new candidate if the secret scan rejects it", async () => {
  const f = await candidate();
  await writeFile(join(f.bin, "gitleaks"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  expect(() => f.run(f.output)).toThrow();
  await expect(stat(f.output)).rejects.toThrow();
  expect(await readFile(join(f.path, "src/demo.ts"), "utf8")).toContain("demo = true");
});

it("marks a candidate with a pending license as unlicensed and blocked for publication", async () => {
  const f = await candidate();
  await f.put("docs/public-release/LICENSE.txt", "License decision pending\nAll rights reserved.\n");
  f.git(["add", "."]); f.git(["commit", "-m", "pending license"]);
  f.run(f.output);
  const manifest = JSON.parse(await readFile(join(f.output, "RELEASE-MANIFEST.json"), "utf8"));
  expect(manifest.publication).toBe("blocked-license-selection");
  expect(manifest.license).toBe("UNLICENSED");
});

it("uses neutral default LaunchAgent labels with no personal reverse-DNS identifiers in exportable files", async () => {
  expect(DEFAULT_SERVICE_LABEL).toBe("local.merge-monitor");
  const personalLabelRe = /\bcom\.[a-z0-9_-]+\.merge-monitor\b/i;
  for (const rel of [
    "scripts/install-service.mjs",
    "scripts/service-env.mjs",
    "docs/TEAM_DISPATCH.md",
    "tests/assignments.test.mjs",
    "tests/supervise-dispatcher.test.mjs",
  ]) {
    const content = await readFile(new URL(`../${rel}`, import.meta.url), "utf8");
    expect(content, rel).not.toMatch(personalLabelRe);
  }
});

it("exports docs/assets PNGs, root CHANGELOG.md, and public package metadata while excluding docs/social and .github/workflows", async () => {
  const f = await candidate();
  const minimalPng = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
    "hex",
  );
  await f.put("docs/assets/board-handoff.png", minimalPng);
  await f.put("docs/public-release/CHANGELOG.md", "# Changelog\n\n## v0.10.1\n");
  await f.put("docs/social/2026-11-23/draft.txt", "PRIVATE_SOCIAL_DRAFT\n");
  await f.put(".github/workflows/ci.yml", "name: never-export\n");
  f.git(["add", "."]);
  f.git(["commit", "-m", "add assets, changelog, and excluded files"]);

  f.run(f.output);

  expect(await readFile(join(f.output, "docs/assets/board-handoff.png"))).toEqual(minimalPng);
  expect(await readFile(join(f.output, "CHANGELOG.md"), "utf8")).toContain("v0.10.1");
  await expect(stat(join(f.output, "docs/public-release/CHANGELOG.md"))).rejects.toThrow();
  await expect(stat(join(f.output, "docs/social/2026-11-23/draft.txt"))).rejects.toThrow();
  await expect(stat(join(f.output, ".github/workflows/ci.yml"))).rejects.toThrow();

  const exportedPkg = JSON.parse(await readFile(join(f.output, "package.json"), "utf8"));
  expect(exportedPkg.private).toBe(true);
  expect(exportedPkg.license).toBe("MIT");
  expect(exportedPkg.homepage).toBe("https://garovartabedian.com/work/merge-monitor");
  expect(exportedPkg.repository?.url).toBe("https://github.com/Vartabg/merge-monitor-public.git");
  expect(exportedPkg.bugs?.url).toBe("https://github.com/Vartabg/merge-monitor-public/issues");
  expect(exportedPkg.keywords).toContain("mcp");
});

it("refuses export when a PNG asset embeds an unredacted personal path chunk", async () => {
  const f = await candidate();
  const poisonedPng = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    Buffer.from(`tEXtSource\0${SAMPLE_HOME}/private-screenshot.png`),
  ]);
  await f.put("docs/assets/leaked.png", poisonedPng);
  f.git(["add", "docs/assets/leaked.png"]);
  f.git(["commit", "-m", "add leaked png fixture"]);
  expect(() => f.run(f.output)).toThrow(/personal path or username/);
  await expect(stat(f.output)).rejects.toThrow();
});
