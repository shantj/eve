import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const base = await mkdtemp(join(tmpdir(), "eve-room-test-"));
process.env.EVE_HOME = join(base, "runs");
const { roomView, postToRoom, roomStep, roomDirections, decideInRoom } =
  await import("../src/project-room.mjs");
const office = await import("../src/bot-office.mjs");
const { botStep } = await import("../src/bot-worker.mjs");
const { create, writeRun } = await import("../src/company.mjs");
const { taskRoomDirections } = await import("../src/task-directions.mjs");
after(async () => rm(base, { recursive: true, force: true }));
const result = (text, opts = {}) => ({
  output: {
    text,
    impact: "none",
    direction: "",
    questions: [],
    references: ["state"],
    ...opts,
  },
  model: "test-only",
  effort: "low",
});
await office.seedTeam();
test("发言与交付独立：指定员工、两人会商、采纳方向、跨项目隔离、真实后续工单回执", async () => {
  const s = await office.createMission({
      lead: "lead",
      members: ["engineer-a", "engineer-b", "qa"],
      format: "module",
      goal: "只返回一个问候",
    }),
    id = s.id;
  const other = (
    await office.createMission({
      lead: "lead",
      members: [],
      format: "draft",
      goal: "独立的一个草稿",
    })
  ).id;
  const q = { to: "bot:qa", text: "具体哪个用例跑过？", requestId: "q" };
  const [qa, copy] = await Promise.all([postToRoom(id, q), postToRoom(id, q)]);
  assert.deepEqual(qa, copy);
  await assert.rejects(postToRoom(other, q), /成员/);
  const t = await postToRoom(id, { kind: "idea", text: "想加自动翻译" });
  assert.deepEqual(await office.readMission(id), s);
  await roomStep("bot:qa", async ({ inputs }) => {
    assert.equal(inputs.self.id, "qa");
    assert.ok(inputs.facts.some((f) => f.id === "m1"));
    return result("还没有任何用例通过", { references: ["m1"] });
  });
  await roomStep("bot:lead", async () =>
    result("请评估实现和验收", {
      questions: [
        { actor: "bot:engineer-a", text: "需要什么接口？" },
        { actor: "bot:qa", text: "怎么验收？" },
      ],
    }),
  );
  await Promise.all(
    ["engineer-a", "qa"].map((w) =>
      roomStep("bot:" + w, async ({ inputs }) =>
        result(inputs.question + " 需要新的外部依赖"),
      ),
    ),
  );
  await roomStep("bot:lead", async ({ inputs }) => {
    assert.equal(
      inputs.conversation.filter((p) => p.type === "opinion").length,
      2,
    );
    return result("要增范围，等 CEO 决定", {
      impact: "decision",
      direction: "增加翻译前先验证离线接口，无法满足时请找 CEO",
    });
  });
  assert.deepEqual(await roomDirections(id), []);
  const view = await roomView(id);
  assert.equal(view.threads[0].posts[1].references[0].id, "m1");
  assert.equal(view.threads[1].status, "decision");
  assert.ok(
    view.worklog.some(
      (m) =>
        m.from === "bot:lead" && m.to === "bot:qa" && m.text === "怎么验收？",
    ),
  );
  await decideInRoom(id, { thread: t.id, decision: "approve" });
  await assert.rejects(decideInRoom(id, { thread: t.id, decision: "approve" }));
  assert.deepEqual(await roomDirections(other), []);
  // Dispatch exactly this mission first, independent of mission directory order.
  await office.changeMission(other, (x) => {
    x.phase = "ceo";
  });
  await botStep("lead", async ({ inputs }) => {
    assert.equal(inputs.projectDirection[0].thread, t.id);
    return {
      model: "test-only",
      output: {
        action: "ask_ceo",
        to: "",
        text: "翻译接口需要确认。",
        content: "",
        items: [],
      },
    };
  });
  const after = await roomView(id);
  assert.ok(
    after.worklog.some(
      (m) => m.kind === "received_direction" && m.to === "lead",
    ),
  );
  assert.equal((await office.readMission(id)).phase, "ceo");
  const follow = await postToRoom(id, {
    parent: qa.id,
    to: "bot:qa",
    text: "上一个回答依据哪条记录？",
  });
  await roomStep("bot:qa", async ({ inputs }) => {
    assert.ok(inputs.conversation.some((p) => p.text === "还没有任何用例通过"));
    return result("根据先前工单");
  });
  assert.equal(
    (await roomView(id)).threads.find((t) => t.id === follow.id).status,
    "answered",
  );
  assert.equal((await office.readMission(id)).phase, "ceo");
});
test("iOS 双入口共享讨论；卡住的项目也可问；失败可续同一条；新工单收到决定，重试不替换旧输入", async () => {
  const s = await office.createMission({
    lead: "lead",
    members: [],
    format: "draft",
    goal: "离线贺卡项目",
  });
  const p = await create(s.goal, "model", {}, [], "", {
    originMission: s.id,
    botTeam: { ops: "lead" },
  });
  await office.changeMission(s.id, (x) => {
    x.format = "ios";
    x.phase = "ios";
    x.nativeProject = p.id;
  });
  p.phase = "blocked";
  p.reason = "缺少真实接口";
  await writeRun(p);
  assert.deepEqual(await taskRoomDirections(p, "qa", "before"), []);
  const { id } = await postToRoom(p.id, {
    to: "role:design",
    text: "保留设计中已经约定的白色背景",
    kind: "idea",
  });
  await roomStep(null, async () => {
    throw Error("暂时无法回复");
  });
  assert.equal((await roomView(s.id)).threads[0].status, "failed");
  await decideInRoom(s.id, { thread: id, decision: "retry" });
  await roomStep(null, async ({ inputs, employeeId }) => {
    assert.equal(employeeId, "design");
    assert.equal(inputs.facts[0].reason, p.reason);
    return result("在原范围内落实", {
      impact: "within",
      direction: "保留白色背景",
    });
  });
  assert.equal((await roomView(p.id)).threads.length, 1);
  assert.equal((await roomView(s.id)).threads[0].status, "adopted");
  assert.deepEqual(await taskRoomDirections(p, "qa", "before"), []);
  assert.equal(
    (await taskRoomDirections(p, "qa", "after"))[0].direction,
    "保留白色背景",
  );
});

test("工作日志还原工程师求助、同行建议、处理结果，以及重试成功之前的错误", async () => {
  const { projectLog } = await import("../src/project-log.mjs");
  const { runDir, save } = await import("../src/files.mjs");
  const p = await create("纯测试：公开明信片", "model", {}, [], "", {});
  const dir = join(runDir(p.id), "employees", "platform", "adviseUI-v1");
  const at = "2026-12-01T04:05:00Z",
    later = "2026-12-01T04:06:00Z";
  await save(join(dir, "assignment.json"), {
    job: "adviseUI",
    startedAt: at,
    inputs: { question: "私有字段会被分享怎么办？" },
  });
  await save(join(dir, "last-error.json"), { at, error: "模型中断" });
  let rows = await projectLog(null, p);
  assert.ok(
    rows.some(
      (x) =>
        x.from === "ios" &&
        x.to === "platform" &&
        x.text === "私有字段会被分享怎么办？",
    ),
  );
  assert.ok(!rows.some((x) => x.kind === "reply"));
  await save(join(dir, "delivery.json"), {
    finishedAt: later,
    output: { advice: "导出时只选公开字段", tradeoff: "避免复用私有对象" },
  });
  p.discussions = [
    {
      round: 1,
      questions: [{ from: "ios", question: "私有字段会被分享怎么办？" }],
      pm: { recommendation: "公开卡仅保留目标" },
      resolution: {
        decision: "用独立的公开对象",
        reason: "避免泄露",
        blocker: "",
      },
    },
  ];
  rows = await projectLog(null, p);
  assert.ok(
    rows.some(
      (x) =>
        x.from === "platform" &&
        x.to === "ios" &&
        x.text.includes("导出时只选公开字段"),
    ),
  );
  assert.ok(
    rows.some(
      (x) => x.kind === "resolution" && x.text === "用独立的公开对象；避免泄露",
    ),
  );
  assert.ok(rows.some((x) => x.kind === "error" && x.text === "模型中断"));
  assert.ok(rows.some((x) => x.kind === "completed" && x.at === later));
});
