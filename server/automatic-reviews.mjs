import { tmpdir } from "node:os";
import { freeDiskGiB } from "../scripts/dispatch.mjs";
import { reviewerModel } from "../scripts/review-config.mjs";
import { runReview } from "../scripts/review-adapters.mjs";

export function createReviewRunner(
  board,
  dispatch,
  { review = runReview, disk = freeDiskGiB, projectPaths = [] } = {},
) {
  const active = new Map();
  const pool = dispatch?.automaticReviews;
  let timer,
    polling,
    stopped = false;
  const warn = () =>
    console.warn(
      "[roundtable] Unable to update review status. Check private state and disk space.",
    );

  async function execute(job, controller) {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
    try {
      const response = await review(job, pool, signal, projectPaths);
      signal.throwIfAborted();
      await board.advanceReview(job, "replied", response);
    } catch {
      // Never log client output, submitted text or provider error details.
      await board.advanceReview(job, "failed");
    }
  }
  async function scan() {
    const jobs = board.pendingReviews();
    for (const [key, { controller }] of active) {
      if (!jobs.some((job) => job.messageId === key)) controller.abort();
    }
    for (const job of jobs) {
      if (stopped) return;
      const key = job.messageId;
      if (active.has(key)) continue;
      // A running record without an owned attempt was interrupted. Retrying
      // would double-spend quota if a provider already received the request.
      if (
        job.status === "running" ||
        !pool?.projects.includes(job.project) ||
        !pool.reviewers.some((id) => "auto-" + id === job.agent) ||
        reviewerModel(pool, job.agent) !== job.model
      ) {
        await board.advanceReview(job, "failed");
        continue;
      }
      if (active.size >= 2) continue;
      let free;
      try {
        free = await disk(tmpdir());
      } catch {
        free = NaN;
      }
      if (!Number.isFinite(free) || free < pool.minFreeDiskGiB) {
        if (job.status !== "held") await board.advanceReview(job, "held");
        continue;
      }
      if (stopped || !(await board.advanceReview(job, "running"))) continue;
      if (stopped) {
        await board.advanceReview(job, "failed");
        return;
      }
      const controller = new AbortController();
      const done = execute(job, controller)
        .catch(warn)
        .finally(() => active.delete(key));
      active.set(key, { controller, done });
    }
  }
  function tick() {
    if (stopped) return Promise.resolve();
    polling ??= scan().finally(() => {
      polling = undefined;
    });
    return polling;
  }
  async function drain() {
    await polling;
    await Promise.all(Array.from(active.values(), (entry) => entry.done));
  }
  return {
    tick,
    drain,
    start() {
      if (timer || stopped) return;
      void tick().catch(warn);
      if (!pool) return;
      timer = setInterval(() => void tick().catch(warn), 1500);
      timer.unref();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      for (const { controller } of active.values()) controller.abort();
      await drain();
    },
  };
}
