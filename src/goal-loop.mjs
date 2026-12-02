import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { root, runDir, locked, lockState, json, save } from "./files.mjs";

// Only development work can enter this queue. Shipping and Apple receipts have separate owners.
export const handoffs = new Set([
  "product_hold",
  "ready",
  "blocked",
  "signed",
  "prepared",
  "uploaded",
  "submitted",
  "listed",
  "uploading",
  "submitting",
]);
const file = (id) => join(runDir(id), "goal-loop.json");
const checkpointOf = (s) =>
  [
    s.phase,
    s.attempt,
    s.fitIntake?.revision || 1,
    ...(s.extraQA ? [s.extraQA.revision] : []),
  ].join(":");
export async function loopState(id) {
  try {
    return await json(file(id));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
}
const optional = async (path) => {
  try {
    return await json(path);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
};
export function goalLoop({ read, execute, running, reflect, retryMs = 15000 }) {
  const timers = new Map();
  let stopped = false;
  function wake(id, delay = 0) {
    if (stopped || timers.has(id)) return;
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void tick(id).catch((e) => console.error("EVE 调度", id, e.message));
      }, delay).unref(),
    );
  }
  // A delivered App never re-enters development merely because the service stopped during reflection.
  async function finishLearning(s, dir) {
    if (
      stopped ||
      !reflect ||
      s.driver !== "model" ||
      !s.employeeVersion ||
      !["ready", "product_hold", "blocked"].includes(s.phase)
    )
      return;
    const path = join(dir, "experience", "recovery.json"),
      report = await optional(join(dir, "experience", "review.json"));
    const interruptedBeforeReport =
      !report && (await loopState(s.id))?.status === "active";
    if (
      !interruptedBeforeReport &&
      (!report ||
        report.complete ||
        report.phase !== s.phase ||
        (report.round && report.round !== s.attempt) ||
        !(
          report.interrupted ||
          Object.values(report.people || {}).some(
            (p) =>
              p.status === "retry" &&
              (p.retryable || p.error === "交付等待已暂停，恢复后读取原工单"),
          )
        ))
    )
      return;
    const owner = await lockState(dir);
    if ((owner && !owner.dead) || running.has(s.id)) return wake(s.id, 1000);
    const key = [
        s.phase,
        s.attempt,
        s.fitIntake?.revision || 1,
        s.extraQA?.revision || 0,
        s.digest || s.evidence?.sourceHash || null,
      ].join(":"),
      prior = await optional(path);
    const tries = prior?.key === key ? prior.tries : 0;
    if (tries >= 3) return;
    const next = prior?.key === key ? prior.nextAt : 0;
    if (next > Date.now()) return wake(s.id, next - Date.now());
    const entry = {
      key,
      tries: tries + 1,
      nextAt: Date.now() + retryMs * 2 ** tries,
    };
    await save(path, { ...entry, status: "active" });
    running.set(s.id, "learn");
    try {
      const r = await reflect(s.id);
      await save(path, {
        ...entry,
        status: r.complete
          ? "complete"
          : entry.tries >= 3
            ? "paused"
            : "incomplete",
      });
      if (!r.complete && entry.tries < 3) wake(s.id, retryMs * 2 ** tries);
    } catch (e) {
      await save(path, {
        ...entry,
        status: entry.tries >= 3 ? "paused" : "incomplete",
        error: e.message,
      });
      if (entry.tries < 3) wake(s.id, retryMs * 2 ** tries);
    } finally {
      running.delete(s.id);
    }
  }
  async function tick(id) {
    if (stopped) return;
    if (running.has(id)) return wake(id, 1000);
    const dir = runDir(id),
      lease = join(dir, "dispatch");
    await mkdir(lease, { recursive: true });
    try {
      await locked(lease, async () => {
        const s = await read(id),
          prev = await loopState(id);
        if (!s.autoDispatch) return;
        if (handoffs.has(s.phase)) return finishLearning(s, dir);
        const checkpoint = checkpointOf(s);
        const same = prev?.checkpoint === checkpoint;
        if (same && ["paused", "finished"].includes(prev.status)) return;
        if (same && prev.nextAt > Date.now())
          return wake(id, prev.nextAt - Date.now());
        const owner = await lockState(dir);
        if ((owner && !owner.dead) || running.has(id)) return wake(id, 1000);
        const tries = same ? prev.tries + 1 : 1;
        const base = { checkpoint, tries };
        if (tries > 3)
          return save(file(id), {
            ...base,
            status: "paused",
            error: "同一阶段反复中断；请检查本机服务后重试。",
          });
        running.set(id, "run");
        try {
          await save(file(id), { ...base, status: "active" });
          await execute(id, {
            log: () => {},
            serialRetry: tries > 1 || prev?.serialRetry === true,
          });
          await save(file(id), { ...base, status: "finished" });
          if (reflect) wake(id);
        } catch (e) {
          const after = await read(id);
          const current = checkpointOf(after);
          const count = current === checkpoint ? tries : 1;
          const retry =
            e.retryable === true && count < 3 && !handoffs.has(after.phase);
          const delay = retryMs * 2 ** (count - 1);
          await save(file(id), {
            checkpoint: current,
            tries: count,
            status: retry ? "waiting" : "paused",
            error: String(e.message).slice(0, 2000),
            ...(retry ? { nextAt: Date.now() + delay } : {}),
          });
          if (retry) wake(id, delay);
        } finally {
          running.delete(id);
        }
      });
    } catch (e) {
      if (
        e.code === "EEXIST" ||
        e.message.startsWith("项目已锁定") ||
        e.message.startsWith("项目锁已更新")
      )
        wake(id, 1000);
      else throw e;
    }
  }
  return {
    wake,
    async recover() {
      let dirs;
      try {
        dirs = await readdir(root, { withFileTypes: true });
      } catch (e) {
        if (e.code === "ENOENT") return;
        throw e;
      }
      await Promise.all(
        dirs
          .filter(
            (d) => d.isDirectory() && /^[a-z0-9][a-z0-9-]{0,80}$/.test(d.name),
          )
          .map(async (d) => {
            try {
              const s = await read(d.name);
              if (!s.autoDispatch) return;
              if (handoffs.has(s.phase)) {
                if (reflect) wake(s.id);
                return;
              }
              const prior = await loopState(s.id);
              if (
                prior?.checkpoint === checkpointOf(s) &&
                ["paused", "finished"].includes(prior.status)
              )
                return;
              wake(s.id);
            } catch (e) {
              if (e.code !== "ENOENT")
                console.error("无法恢复项目", d.name, e.message);
            }
          }),
      );
    },
    async resume(id) {
      const lease = join(runDir(id), "dispatch");
      await mkdir(lease, { recursive: true });
      await locked(lease, async () => {
        const previous = await loopState(id);
        await save(file(id), {
          status: "queued",
          serialRetry: !!previous?.error,
        });
      });
      clearTimeout(timers.get(id));
      timers.delete(id);
      wake(id);
    },
    stop() {
      stopped = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
