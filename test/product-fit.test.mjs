import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { direction, fixture } from "../examples/demo.mjs";
const temp = await mkdtemp(join(tmpdir(), "eve-product-fit-"));
process.env.EVE_HOME = temp;
const { create, run, readRun, writeRun, requestFitReview } = await import(
  "../src/company.mjs"
);
const { requireDeviceGate, confirmDeviceGate, readDeviceGate } = await import(
  "../src/device-gate.mjs"
);
const { ship } = await import("../src/publish.mjs");
const { save } = await import("../src/files.mjs");
after(() => rm(temp, { recursive: true, force: true }));
const goal = {
  id: "voice",
  target: "收件会话显示语音气泡",
  proxy: "打开聊天列表",
  value: "省去找人和切换输入",
  dependency: "external",
};
const check = (verdict, quote = "") => ({
  missing: [],
  checks: [{ id: "voice", verdict, reason: "检查收件会话中的语音", quote }],
});
async function exercise(s, overrides) {
  const calls = [];
  const done = await run(s.id, {
    log() {},
    agent: async ({ kind }) => {
      calls.push(kind);
      return overrides[kind] || fixture(kind);
    },
    check() {
      throw Error("unexpected engineering work");
    },
  });
  return { done, calls };
}
test("trial cannot substitute a handoff or employee-invented proof for an external user outcome", async () => {
  for (const [tech, qa] of [
    [check("local"), check("gap")],
    [
      check("external", "不存在的真机结果"),
      check("external", "不存在的真机结果"),
    ],
  ]) {
    const s = await create("给指定家人发微信语音", "model", {}, [], "", {
      purpose: "trial",
      evidence: "设备观察：只打开聊天列表",
    });
    const { done, calls } = await exercise(s, {
      fitPlan: { goals: [goal] },
      fitTech: tech,
      fitQA: qa,
    });
    assert.equal(done.phase, "product_hold");
    assert.ok(!calls.includes("design"));
    assert.ok(!calls.includes("ui"));
    assert.equal(done.fit.demand.verdict, "unknown");
    assert.equal(await readDeviceGate(s.id), null);
    await assert.rejects(ship(s.id, "upload", "x"), /演练/);
  }
});
test("engineering observations cannot validate demand; one missing CEO goal prevents development", async () => {
  const s = await create(direction, "model", {}, [], "", {
    evidence: "技术路径已完成",
  });
  const fake = {
    ...(await fixture("fitDemand")),
    verdict: "supported",
    quote: "技术路径已完成",
  };
  const { done, calls } = await exercise(s, { fitDemand: fake });
  assert.equal(done.phase, "product_hold");
  assert.equal(done.fit.demand.verdict, "unknown");
  assert.ok(!calls.includes("design"));
  await requestFitReview(
    s.id,
    "补充真实用户观察",
    "",
    undefined,
    "目标用户在实验中少做两步",
  );
  const qa = { ...(await fixture("fitQA")), missing: ["遗漏了收件人确认"] };
  const next = await exercise(s, {
    fitQA: qa,
    fitDemand: { ...fake, quote: "少做两步" },
  });
  assert.equal(next.done.fit.demand.verdict, "supported");
  assert.deepEqual(next.done.fit.issues, ["遗漏了收件人确认"]);
  assert.ok(!next.calls.includes("design"));
});
test("a success-insensitive test contract cannot start implementation even for feasible local goals", async () => {
  const s = await create(direction, "model", {}, [], "", { purpose: "trial" });
  const coverage = await fixture("fitCoverage");
  coverage.checks[0].verdict = "gap";
  coverage.checks[0].reason = "按钮存在也会通过";
  const { done, calls } = await exercise(s, { fitCoverage: coverage });
  assert.equal(calls.filter((k) => k === "acceptance").length, 2);
  assert.equal(calls.filter((k) => k === "fitCoverage").length, 2);
  assert.ok(!calls.includes("ui"));
  assert.equal(done.phase, "product_hold");
  assert.match(done.reason, /按钮存在/);
});
test("real external prerequisites create a release gate without CEO opting in; each result is bound to this source and target", async () => {
  const proof = "受控演练记录：在测试会话中显示原生语音气泡";
  const s = await create("语音交付", "model", {}, [], "", {
    evidence: proof,
    marketEvidence: "观察记录：找到会话需要他人帮助",
  });
  const checks = check("external", "测试会话中显示原生语音气泡");
  const { done } = await exercise(s, {
    fitPlan: { goals: [goal] },
    fitTech: checks,
    fitQA: checks,
    fitDemand: {
      ...(await fixture("fitDemand")),
      verdict: "supported",
      quote: "找到会话需要他人帮助",
    },
    fitCoverage: {
      checks: [
        { id: "voice", verdict: "gap", criteriaIds: [], reason: "仅测试回跳" },
      ],
    },
  });
  assert.equal(done.phase, "product_hold");
  const gate = await readDeviceGate(s.id);
  assert.deepEqual(gate.goals, [{ id: goal.id, target: goal.target }]);
  const release = {
    ...done,
    phase: "prepared",
    digest: "abc",
    fit: { ...done.fit, issues: [] },
  };
  await writeRun(release);
  const result = {
    ...gate.goals[0],
    outcome: "reached",
    observed: "收件会话显示语音气泡",
  };
  for (const rows of [
    undefined,
    [],
    [{ ...result, outcome: "proxy" }],
    [{ ...result, target: "打开微信" }],
  ])
    await assert.rejects(
      confirmDeviceGate(s.id, "abc", proof, rows),
      /逐项|每个/,
    );
  await confirmDeviceGate(s.id, "abc", proof, [result]);
  await requireDeviceGate(release);
  await assert.rejects(
    requireDeviceGate({ ...release, digest: "xyz" }),
    /真机/,
  );
  await save(join(temp, s.id, "release/device-gate.json"), {
    requirement: "旧记录",
    confirmation: { source: "abc", evidence: proof },
  });
  await assert.rejects(requireDeviceGate(release), /逐项/);
});
