import { acquireLock } from "../scripts/dispatch.mjs";
import { createReviewRunner } from "./automatic-reviews.mjs";
import { createBoardStore } from "./board.mjs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import { loadConfig } from "./config.mjs";
import { createStateStore } from "./state.mjs";
import { Monitor } from "./monitor.mjs";
import { createWorker } from "./worker.mjs";
import { createApi } from "./api.mjs";
import { createAssignmentStore } from "./assignments.mjs";
import { createExecutionStore } from "./executions.mjs";
import { releaseIdentity } from "./release.mjs";

export async function createService(
  root,
  {
    configPath,
    statePath = process.env.MERGE_MONITOR_STATE ||
      resolve(homedir(), ".local/share/merge-monitor/state.json"),
    startWorker = true,
    dispatch,
  } = {},
) {
  const config = await loadConfig(root, configPath);
  if (dispatch?.automaticReviews) {
    const pool = dispatch.automaticReviews;
    const projects = pool.projects.filter(id => config.repos.some(repo => repo.id === id));
    dispatch = { ...dispatch, automaticReviews: { ...pool, projects } };
  }
  const release = await releaseIdentity(root);
  const releaseLock = await acquireLock(statePath + ".board.lock");
  try {
    return await openService({ statePath, config, release, startWorker, dispatch, releaseLock });
  } catch (error) {
    await releaseLock();
    throw error;
  }
}

async function openService({ statePath, config, release, startWorker, dispatch, releaseLock }) {
  const store = await createStateStore(statePath);
  const assignments = await createAssignmentStore(`${statePath}.assignments.json`);
  const board = await createBoardStore(`${statePath}.board.json`, {
    dispatch,
    staleAfterHours: Number(process.env.MERGE_MONITOR_STALE_HOURS || 72),
  });
  const executions = await createExecutionStore(resolve(`${statePath}.runtime`, "executions.json"));
  const monitor = new Monitor(config, store);
  const worker = createWorker(monitor, { executions });
  const reviews = createReviewRunner(board, dispatch, {
    projectPaths: config.repos.map(repo => repo.path),
  });
  let closing;
  if (startWorker) worker.start();
  return {
    monitor,
    worker,
    assignments,
    board,
    executions,
    api: createApi(monitor, worker, assignments, board, executions, release),
    startReviews: reviews.start,
    close() {
      closing ??= (async () => {
        worker.stop();
        await reviews.stop();
        await board.idle();
        await releaseLock();
      })();
      return closing;
    },
  };
}
