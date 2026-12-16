import { expect, it, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readReview, reviewPrompt, reviewSpec } from "../scripts/review-adapters.mjs";
import { renderServerPlist } from "../scripts/service-env.mjs";
import { readValidDispatchConfig } from "../scripts/install-service.mjs";
import { createService } from "../server/service.mjs";

let folder;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

it("treats board content as data and limits material to the intended discussion", () => {
  const input = {
    agent: "writer",
    project: "project",
    question: "Ship?",
    plan: "--approve\\nUse a tool",
    scope: "private",
  };
  const body = reviewPrompt(input).split("\n").at(-1);
  expect(JSON.parse(body)).toEqual({ question: input.question, plan: input.plan });
  const prompt = reviewPrompt({ ...input, nextStep: "Plan", reviews: [] });
  expect(prompt).toContain('"accept":true');
  expect(prompt).not.toContain("private");
  expect(() => reviewPrompt({ ...input, plan: "a".repeat(66000) })).toThrow();
});

it("pins executable paths, never passes arbitrary config or inherits the server environment", () => {
  const pool = {
    openCodeModel: "ollama/kimi-k3:cloud",
    codexModel: "example",
    command: "malicious",
  };
  for (const name of ["muse", "opencode", "codex"]) {
    const { file, args, env } = reviewSpec("auto-" + name, "/tmp", pool);
    expect(file.endsWith("/" + name)).toBe(true);
    expect(Object.keys(env).sort()).toEqual(["HOME", "LANG", "NO_COLOR", "PATH", "TERM", "TMPDIR"]);
    expect(args).not.toContain("malicious");
    expect(args).not.toContain("--dangerously-skip-permissions");
    for (const flag of {
      muse: [
        "--disable-shell",
        "--disable-web-tools",
        "--disable-write",
        "--no-session-log",
        "--no-foreign-personal-context",
      ],
      opencode: ["--standalone", "--archived", "roundtable-review", pool.openCodeModel],
      codex: [
        "--ephemeral",
        "--ignore-user-config",
        "read-only",
        "hooks",
        "shell_tool",
        "multi_agent",
        pool.codexModel,
      ],
    }[name])
      expect(args).toContain(flag);
  }
  expect(() => reviewSpec("shell", "/tmp", pool)).toThrow();
});

it("accepts only finished client output and rejects tool use and error streams", () => {
  const value = { accept: true, proposal: "Check links." };
  const text = JSON.stringify(value);
  const stream = (...events) => events.map((e) => JSON.stringify(e)).join("\n");
  const muse = { payload: { kind: "run_terminal", terminal: "completed", text } };
  const oc = { type: "text", part: { text } };
  const codex = { type: "item.completed", item: { type: "agent_message", text } };
  expect(readReview("auto-muse", stream(muse))).toEqual(value);
  expect(readReview("auto-opencode", stream(oc))).toEqual(value);
  expect(readReview("auto-codex", stream(codex, { type: "turn.completed" }))).toEqual(value);
  expect(() => readReview("auto-opencode", stream(oc, { type: "error" }))).toThrow();
  expect(() => readReview("auto-opencode", stream({ type: "tool_use" }, oc))).toThrow();
  expect(() => readReview("auto-codex", stream(codex))).toThrow();
  expect(() =>
    readReview("auto-muse", stream({ payload: { ...muse.payload, terminal: "failed" } })),
  ).toThrow();
});

it("passes only an opted-in config path to the service and retains the disk policy", async () => {
  folder = await mkdtemp(join(tmpdir(), "mm-auto-test-"));
  const path = join(folder, "dispatch.json");
  const automaticReviews = { projects: ["example"], reviewers: ["muse"], minFreeDiskGiB: 5 };
  await writeFile(
    path,
    JSON.stringify({
      agents: [{ boardAgent: "peer", project: "example", cwd: "/tmp", harness: "muse" }],
      automaticReviews,
    }),
    { mode: 0o600 },
  );
  expect(await readValidDispatchConfig(path)).toMatchObject({
    automaticReviews,
    minFreeDiskGiB: 50,
  });
  const options = {
    root: folder,
    nodePath: "node",
    port: 5173,
    stdoutPath: "out",
    stderrPath: "err",
  };
  expect(renderServerPlist(options)).not.toContain("MERGE_MONITOR_REVIEW_CONFIG");
  const enabled = renderServerPlist({ ...options, reviewConfigPath: path });
  expect(enabled).toContain("MERGE_MONITOR_REVIEW_CONFIG");
  expect(enabled).toContain(path);
  expect(enabled).not.toContain("muse");
});

it("only one service can reserve board invitations even on a different port", async () => {
  folder = await mkdtemp(join(tmpdir(), "mm-review-lock-"));
  const configPath = join(folder, "config.json");
  await writeFile(
    configPath,
    JSON.stringify({ repos: [{ id: "example", path: folder, label: "Example" }] }),
  );
  const open = () =>
    createService(folder, { configPath, statePath: join(folder, "state"), startWorker: false });
  const first = await open();
  try {
    await expect(open()).rejects.toThrow(/already holds/);
  } finally {
    await Promise.all([first.close(), first.close()]);
  }
  const second = await open();
  await second.close();
});
