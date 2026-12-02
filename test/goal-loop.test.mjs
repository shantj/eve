import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fork } from "node:child_process";
import { once } from "node:events";
const dir = await mkdtemp(join(tmpdir(), "eve-goal-tests-"));
process.env.EVE_HOME = join(dir, "runs");
const { create, run, readRun, writeRun, requestFitReview } = await import(
  "../src/company.mjs"
);
const { deskServer } = await import("../src/desk.mjs");
const { runDir, save, sha } = await import("../src/files.mjs");
const { loopState } = await import("../src/goal-loop.mjs");
const { recordImpact } = await import("../src/impact.mjs");
const { outcome } = await import("../src/outcome.mjs");
test("two recovering desks reclaim a killed worker and dispatch the goal only once", async () => {
  const s = await create("interrupted goal", "demo", {}, [], "", {
    autoDispatch: true,
  });
  const worker = join(dir, "crash.mjs");
  await save(
    worker,
    [
      'import {mkdir} from "node:fs/promises";',
      'import {join} from "node:path";',
      "import {runDir,locked,save} from " +
        JSON.stringify(new URL("../src/files.mjs", import.meta.url).href) +
        ";",
      'const d=runDir(process.argv[2]), lease=join(d,"dispatch");await mkdir(lease);',
      'await locked(lease,()=>locked(d,async()=>{await save(join(d,"goal-loop.json"),{status:"active",checkpoint:"charter:1:1",tries:1});process.send("entered");await new Promise(r=>setInterval(r,60000));}));',
    ].join("\n"),
  );
  const child = fork(worker, [s.id], {
    execArgv: [],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  await once(child, "message");
  const dead = once(child, "exit");
  child.kill("SIGKILL");
  await dead;
  let calls = 0;
  const execute = async (id) => {
    assert.equal(id, s.id);
    calls++;
    await wait(30);
    const state = await readRun(id);
    state.phase = "ready";
    await writeRun(state);
  };
  const pair = await Promise.all([service(execute), service(execute)]);
  try {
    await until(async () => (await loopState(s.id))?.status === "finished");
    assert.equal(calls, 1);
    assert.equal((await loopState(s.id)).tries, 2);
  } finally {
    await Promise.all(pair.map((s) => s.close()));
  }
});
after(() => rm(dir, { recursive: true, force: true }));
async function until(fn) {
  for (let n = 0; n < 200; n++) {
    const val = await fn();
    if (val) return val;
    await wait(10);
  }
  assert.fail("expected condition did not arrive");
}
async function service(execute, retryMs = 20) {
  const app = deskServer({
    execute,
    retryMs,
    watcher: { start() {}, stop() {} },
  });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + app.address().port;
  return {
    post: async (path, v) => {
      const r = await fetch(origin + "/api/" + path, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "X-Eve-Desk": "1",
        },
        body: JSON.stringify(v),
      });
      assert.ok(r.ok, await r.clone().text());
      return r.json();
    },
    close: () => new Promise((r) => app.close(r)),
  };
}
test("enrolled goal resumes after service restart, while drafts and approval stages stay idle", async () => {
  const draft = await create("draft", "demo");
  const approved = await create("wait for CEO", "demo", {}, [], "", {
    autoDispatch: true,
  });
  approved.phase = "prepared";
  await writeRun(approved);
  const calls = [];
  const first = await service(async (id) => {
    calls.push(id);
    throw Object.assign(Error("upstream unavailable"), { retryable: true });
  }, 500);
  let id;
  try {
    ({ id } = await first.post("projects", { demo: true, autoDispatch: true }));
    await until(async () => (await loopState(id))?.status === "waiting");
  } finally {
    await first.close();
  }
  const next = await service(async (id) => {
    calls.push(id);
    const s = await readRun(id);
    s.phase = "product_hold";
    await writeRun(s);
  });
  try {
    await until(async () => (await loopState(id))?.status === "finished");
    assert.deepEqual(calls, [id, id]);
    assert.equal((await readRun(draft.id)).phase, "charter");
    assert.equal((await readRun(approved.id)).phase, "prepared");
  } finally {
    await next.close();
  }
});
test("temporary errors stop after three attempts; a business or configuration failure waits for explicit action", async () => {
  const counts = new Map();
  let temporary = true;
  const srv = await service(async (id) => {
    counts.set(id, (counts.get(id) || 0) + 1);
    throw Object.assign(Error("upstream"), { retryable: temporary });
  });
  try {
    const a = await srv.post("projects", { demo: true, autoDispatch: true });
    await until(async () => (await loopState(a.id))?.status === "paused");
    assert.equal(counts.get(a.id), 3);
    temporary = false;
    const b = await srv.post("projects", { demo: true, autoDispatch: true });
    await until(async () => (await loopState(b.id))?.status === "paused");
    assert.equal(counts.get(b.id), 1);
    await srv.post("projects/" + b.id + "/run", {});
    await until(
      async () =>
        counts.get(b.id) === 2 && (await loopState(b.id))?.status === "paused",
    );
  } finally {
    await srv.close();
  }
});
test("host project is never replaced with an independent template; CEO clarification reopens only a development project", async () => {
  const host = await create("embed in existing app", "demo", {}, [], "", {
    surface: "existing-ios",
  });
  const stop = await run(host.id, {
    agent: () => assert.fail("should not substitute a template"),
  });
  assert.equal(stop.phase, "blocked");
  await assert.rejects(access(join(runDir(host.id), "engineering")));
  await assert.rejects(requestFitReview(host.id, "go ahead"));
  const s = await create("goal", "demo");
  s.reason = "what is the intended outcome?";
  s.phase = "blocked";
  await writeRun(s);
  const v = await requestFitReview(s.id, "retain the original goal");
  assert.equal(v.phase, "charter");
  assert.equal(v.attempt, 2);
  assert.equal(v.ceoReply.question, s.reason);
  assert.equal(v.direction, s.direction);
  await access(join(runDir(s.id), "consultations", "before-v1.json"));
});
test("observing a metric requires a matching listed build and completed window; a share or signoff is not growth", async () => {
  const s = await create("growth", "model");
  s.collaborationVersion = 0;
  s.phase = "ready";
  s.listing = { firstMetric: "七日回访人数" };
  const bytes = Buffer.from("fixture source");
  s.digest = sha(bytes);
  s.evidence = { sourceHash: s.digest };
  await save(join(runDir(s.id), "release", "source.zip"), bytes);
  await writeRun(s);
  const obs = {
    sourceDigest: s.digest,
    start: "2026-01-03T00:00:00Z",
    end: "2026-01-10T00:00:00Z",
    value: 3,
    baseline: 2,
    unit: "人",
    cohort: "同一批已安装用户，对比前七天",
    reference: "fixture aggregate report 1",
  };
  assert.equal((await outcome(s)).growth, "未衡量");
  await assert.rejects(recordImpact(s.id, obs));
  s.phase = "listed";
  s.storeStatus = { versionState: "READY_FOR_SALE" };
  s.firstListedAt = "2026-01-01T00:00:00Z";
  await writeRun(s);
  await assert.rejects(recordImpact(s.id, { ...obs, sourceDigest: "old" }));
  await assert.rejects(recordImpact(s.id, { ...obs, start: "2025-01-01" }));
  await assert.rejects(recordImpact(s.id, { ...obs, end: "2999-01-01" }));
  const entry = await recordImpact(s.id, obs);
  assert.equal(entry.metric, s.listing.firstMetric);
  await assert.rejects(recordImpact(s.id, obs));
  const o = await outcome(await readRun(s.id));
  assert.equal(o.impact.value, 3);
  assert.match(o.growth, /未证明因果/);
});

test("terminal learning retries only an interrupted reflection; a second desk cannot duplicate it or re-enter development", async () => {
  const { goalLoop } = await import("../src/goal-loop.mjs");
  const { json } = await import("../src/files.mjs");
  const s = await create("learning recovery", "model", {}, [], "", {
    autoDispatch: true,
  });
  s.phase = "ready";
  await writeRun(s);
  const path = join(runDir(s.id), "experience", "review.json");
  await save(path, {
    phase: "ready",
    round: 1,
    complete: false,
    people: {
      qa: { status: "retry", retryable: true },
      product: { status: "learned" },
    },
  });
  let calls = 0;
  const work = () => assert.fail("development and release must stay stopped");
  const reflect = async (id) => {
    assert.equal(id, s.id);
    calls++;
    await wait(15);
    const r = {
      phase: "ready",
      round: 1,
      complete: true,
      people: { qa: { status: "learned" }, product: { status: "learned" } },
    };
    await save(path, r);
    return r;
  };
  const pair = [1, 2].map(() =>
    goalLoop({
      read: readRun,
      execute: work,
      running: new Map(),
      reflect,
      retryMs: 10,
    }),
  );
  try {
    pair.forEach((l) => l.wake(s.id));
    await until(async () => {
      try {
        return (
          (await json(join(runDir(s.id), "experience", "recovery.json")))
            .status === "complete"
        );
      } catch {
        return false;
      }
    });
    pair.forEach((l) => l.wake(s.id));
    await wait(40);
    assert.equal(calls, 1);
    assert.equal((await readRun(s.id)).phase, "ready");
    const closed = { ...s, id: s.id };
    closed.phase = "prepared";
    await writeRun(closed);
    await save(path, { phase: "ready", complete: false, interrupted: true });
    pair[0].wake(s.id);
    await wait(30);
    assert.equal(calls, 1);
  } finally {
    pair.forEach((l) => l.stop());
  }
});
