import { afterEach, beforeEach, expect, it } from "vitest";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../server/index.mjs";
import { validateConfig } from "../scripts/dispatch.mjs";

const sample = JSON.parse(
  await readFile(new URL("../roundtable.config.example.json", import.meta.url), "utf8"),
);
const monitor = JSON.parse(
  await readFile(new URL("../monitor.config.example.json", import.meta.url), "utf8"),
);
const project = monitor.repos[0].id;
let root, options, running;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "roundtable-config-"));
  const configPath = join(root, "monitor.config.json");
  await writeFile(
    configPath,
    JSON.stringify({
      repos: [
        { id: project, label: "Example", path: root },
        { id: "other", label: "Other", path: join(root, "other") },
      ],
    }),
  );
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "index.html"), "test");
  options = {
    root,
    configPath,
    port: 0,
    startWorker: false,
    statePath: join(root, "state"),
    reviewConfigPath: join(root, "reviews.json"),
  };
});
afterEach(async () => {
  await running?.close();
  running = undefined;
  await rm(root, { recursive: true, force: true });
});
async function open(config, mode = 0o600) {
  await writeFile(options.reviewConfigPath, JSON.stringify(config), { mode });
  running = await startServer(options);
  return running.service.board;
}

it("uses the shipped sample without enabling any launcher or other project", async () => {
  expect(() => validateConfig(sample)).toThrow(/non-empty agents/);
  const board = await open(sample);
  expect(board.view(project, "human")).toMatchObject({
    automaticReviewers: ["auto-qwen"],
    automaticModels: [{ agent: "auto-qwen", model: "qwen3:14b" }],
    interactiveAliases: [],
  });
  expect(board.view(project, "qwen-lead").automaticReviewers).toEqual([]);
  expect(board.view("other")).not.toHaveProperty("automaticReviewers");
  expect(board.pendingReviews()).toEqual([]);
});

it("still accepts a full dispatcher file and keeps the duplicate chat out of the default audience", async () => {
  const settings = {
    agents: [{ boardAgent: "chat", project, harness: "muse", cwd: root }],
    automaticReviews: { projects: [project], reviewers: ["muse"] },
  };
  const board = await open(settings);
  expect(board.view(project).interactiveAliases).toEqual(["chat"]);
  expect(board.view(project, "chat").automaticReviewers).toEqual([]);
});

it.each([
  { automaticReviews: null },
  { automaticReviews: { projects: [project], reviewers: ["shell"] } },
  { automaticReviews: { ...sample.automaticReviews, command: "shell" } },
  { automaticReviews: { ...sample.automaticReviews, minFreeDiskGiB: 4 } },
  { ...sample, extra: true },
  { ...sample, agents: [] },
  { ...sample, agents: "typo" },
])("rejects invalid or mixed settings before opening a board", async (bad) => {
  await expect(open(bad)).rejects.toThrow(/configuration|agents/);
  await expect(readFile(options.statePath + ".board.lock")).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("rejects third-party writes but permits read access under the existing dispatch rules", async () => {
  await writeFile(options.reviewConfigPath, JSON.stringify(sample));
  await chmod(options.reviewConfigPath, 0o666);
  await expect(startServer(options)).rejects.toThrow(/Unsafe file/);
  await chmod(options.reviewConfigPath, 0o644);
  running = await startServer(options);
  expect(running.service.board.view(project).automaticReviewers).toEqual(["auto-qwen"]);
});
it("does not discover a review file next to the monitor config", async () => {
  await writeFile(options.reviewConfigPath, JSON.stringify(sample));
  running = await startServer({ ...options, reviewConfigPath: undefined });
  expect(running.service.board.view(project)).not.toHaveProperty("automaticReviewers");
});
