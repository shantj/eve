import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
const temp = await mkdtemp(join(tmpdir(), "eve-bot-test-"));
process.env.EVE_HOME = join(temp, "runs");
const { deskServer } = await import("../src/desk.mjs");
const office = await import("../src/bot-office.mjs");
const { applyTurn } = await import("../src/bot-turn.mjs");
const { executeExample } = await import("../src/bot-checks.mjs");
async function listen(s) {
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return "http://127.0.0.1:" + s.address().port;
}
async function until(fn) {
  for (let i = 0; i < 500; i++) {
    const x = await fn();
    if (x) return x;
    await delay(60);
  }
  throw Error("timed out");
}
after(async () => {
  await rm(temp, { recursive: true, force: true });
});
test("Desk: named workers consult, independently fail a leaking artifact, resume after a crash, and recall their own work", async (t) => {
  let killOnce = true,
    interrupted,
    remembered,
    receivedAttachment = false,
    requests = 0;
  const restart = new Promise((r) => (interrupted = r));
  const item = (criterion, evidence, input = "", expected = "") => ({
    criterion,
    input,
    expected,
    evidence,
  });
  const stub = createServer(async (req, res) => {
    const chunks = [];
    for await (const x of req) chunks.push(x);
    const data = JSON.parse(Buffer.concat(chunks));
    const x = JSON.parse(data.messages[1].content);
    if (x.projectAttachments?.some((a) => a.text === "合成 PRD，只导出问候"))
      receivedAttachment = true;
    requests++;
    const m = x.message;
    const d = { text: "工作交接", action: "", to: "", content: "", items: [] };
    switch (m.kind) {
      case "goal":
        Object.assign(d, {
          action: "plan",
          to: "engineer-a",
          items: [item("", "只保留问候字段")],
        });
        break;
      case "implement":
        d.action = "send";
        d.to = "engineer-b";
        d.text = "请确认分享范围";
        if (x.personalMemory.length) remembered = x.personalMemory;
        break;
      case "message":
        if (x.self.id === "engineer-b") {
          d.action = "send";
          d.to = "engineer-a";
          d.text = "仅分享 greeting";
          break;
        }
        Object.assign(d, {
          action: "propose",
          to: "engineer-b",
          content: "x=>x",
        });
        break;
      case "review":
        d.action = "pass_review";
        d.to = "qa";
        break;
      case "verify":
        if (
          !m.resumes &&
          x.candidate.version === 1 &&
          !x.history.some((h) => h.from === "CEO")
        ) {
          d.action = "ask_ceo";
          d.text = "确认只分享 greeting？";
          break;
        }
        d.action = "verify";
        d.items = [
          item(
            "C1",
            "检查私人字段",
            '{"greeting":"hi","privateQuestion":"synthetic"}',
            '{"greeting":"hi"}',
          ),
        ];
        break;
      case "rework":
        if (killOnce) {
          killOnce = false;
          interrupted(m.id);
          return;
        }
        Object.assign(d, {
          action: "propose",
          to: "engineer-b",
          content: "x=>({greeting:x.greeting})",
        });
        break;
      case "verified":
        d.action = "finish";
        break;
      default:
        throw Error(m.kind);
    }
    res.end(
      JSON.stringify({
        model: "fixture",
        choices: [{ message: { content: JSON.stringify(d) } }],
      }),
    );
  });
  process.env.EVE_MODEL_URL = await listen(stub);
  delete process.env.EVE_MODEL_URL_QA;
  const desk = deskServer();
  const url = await listen(desk);
  const api = async (path, body) => {
    const r = await fetch(
      url + "/api/" + path,
      body
        ? {
            method: "POST",
            headers: {
              origin: url,
              "x-eve-desk": "1",
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
          }
        : {},
    );
    const data = await r.json();
    assert.ok(r.ok, JSON.stringify(data));
    return data;
  };
  t.after(async () => {
    await new Promise((r) => desk.close(r));
    stub.closeAllConnections();
    await new Promise((r) => stub.close(r));
    await until(async () => !(await office.listBots()).some((b) => b.online));
  });
  const bots = await api("bots/seed", {});
  const fields = {
    goal: "验收分享白名单",
    lead: "lead",
    members: bots.map((b) => b.id),
    format: "module",
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) {
      for (const a of v) fd.append(k, a);
    } else fd.set(k, v);
  }
  fd.set("attachments", new File(["合成 PRD，只导出问候"], "PRD.md"));
  const response = await fetch(url + "/api/missions", {
    method: "POST",
    headers: { origin: url, "x-eve-desk": "1" },
    body: fd,
  });
  assert.equal(response.status, 201, await response.clone().text());
  const { id } = await response.json();
  const state = () => api("missions/" + id);
  await until(async () => (await state()).phase === "ceo");
  const held = await state();
  assert.ok(receivedAttachment);
  const attachment = await fetch(
    url + "/api/missions/" + id + "/attachments/" + held.attachments[0].id,
  );
  assert.equal(await attachment.text(), "合成 PRD，只导出问候");
  assert.equal(held.mail.find((m) => m.id === held.held).to, "qa");
  await api("missions/" + id + "/answer", { answer: "确认，仅 greeting" });
  await until(() => !killOnce);
  const msg = await restart;
  const roster = await api("bots");
  assert.equal(new Set(roster.map((b) => b.pid)).size, 4);
  const prior = roster.find((b) => b.id === "engineer-a").pid;
  process.kill(prior, "SIGKILL");
  const done = await until(async () => {
    const s = await state();
    return s.phase === "delivered" && s;
  });
  assert.equal(done.mail.find((m) => m.id === msg).tries, 2);
  assert.equal(done.versions[0].verification.passed, false);
  assert.equal(
    done.versions[0].verification.checks[0].actual.privateQuestion,
    "synthetic",
  );
  assert.notEqual(done.versions[0].source, done.result.source);
  assert.equal(done.verification.source, done.review.source);
  assert.equal(done.verification.passed, true);
  const authors = done.history.filter((x) => x.type === "propose");
  assert.equal(authors.length, 2);
  assert.notEqual(authors[0].pid, authors[1].pid);
  assert.equal(authors[1].from, "engineer-a");
  const artifact = await fetch(url + "/api/missions/" + id + "/artifact");
  assert.equal(await artifact.text(), "x=>({greeting:x.greeting})");
  const second = await api("missions", fields);
  await until(() => remembered);
  assert.equal(remembered[0].project, id);
  assert.ok(remembered[0].method);
  assert.ok(!JSON.stringify(remembered).includes("synthetic"));
  await until(
    async () => (await office.readMission(second.id)).phase === "ceo",
  );
  const n = requests;
  await delay(180);
  assert.equal(requests, n);
  await writeFile(office.candidatePath(id, done.result.source), "changed");
  assert.equal((await state()).resultValid, false);
  assert.equal(
    (await fetch(url + "/api/missions/" + id + "/artifact")).status,
    400,
  );
});
test("execution accepts only bounded JSON and terminates an unresponsive candidate", async () => {
  assert.equal(await executeExample("a=>a+1", 2), 3);
  for (const source of [
    "()=>undefined",
    "()=>({then(){}})",
    "()=>NaN",
    '()=>"x".repeat(15000)',
    "()=>{while(true){}}",
  ])
    await assert.rejects(executeExample(source, null));
});
test("parallel consultation joins once and neither the author nor a stale reviewer can approve", async () => {
  await office.seedTeam();
  const lead = await office.readBot("lead"),
    a = await office.readBot("engineer-a"),
    b = await office.readBot("engineer-b"),
    q = await office.readBot("qa");
  const m = await office.createMission({
    lead: "lead",
    members: [a.id, b.id, q.id],
    goal: "测试咨询",
    format: "module",
  });
  const state = () => office.readMission(m.id);
  const pending = async (who) =>
    (await state()).mail.find((x) => x.to === who.id && x.status === "queued");
  const apply = async (w, d, row) =>
    applyTurn(
      m.id,
      w,
      row || (await pending(w)),
      { to: "", content: "", items: [], text: "handoff", ...d },
      { pid: process.pid },
    );
  await apply(lead, {
    action: "plan",
    items: [{ evidence: "返回公开问候" }],
    to: a.id,
  });
  await apply(a, {
    action: "consult",
    items: [
      { criterion: b.id, evidence: "约定哪个字段？" },
      { criterion: q.id, evidence: "验收要什么？" },
    ],
  });
  assert.equal(
    (await state()).mail.filter((x) => x.status === "queued").length,
    2,
  );
  await Promise.all([
    apply(b, { action: "reply", text: "greeting" }),
    apply(q, { action: "reply", text: "需要检查私有字段" }),
  ]);
  const task = await pending(a);
  assert.match(task.text, /greeting/);
  assert.match(task.text, /私有字段/);
  assert.equal(
    (await state()).mail.filter((x) => x.status === "queued").length,
    1,
  );
  await assert.rejects(
    apply(a, { action: "propose", to: a.id, content: "x=>x" }),
  );
  await apply(a, { action: "propose", to: b.id, content: "x=>x" });
  await assert.rejects(apply(b, { action: "pass_review", to: a.id }));
  const old = await pending(b);
  await apply(b, { action: "return" });
  await apply(a, { action: "propose", to: b.id, content: "x=>x.greeting" });
  assert.equal(await apply(b, { action: "pass_review", to: q.id }, old), false);
  assert.equal((await state()).candidate.stage, "review");
});
test("one bot can deliver a draft without implying independent acceptance", async () => {
  await office.seedTeam();
  const s = await office.createMission({
    lead: "lead",
    members: [],
    goal: "一段介绍",
    format: "draft",
  });
  const bot = await office.readBot("lead");
  await applyTurn(
    s.id,
    bot,
    s.mail[0],
    { action: "draft", text: "初稿", content: "这是草稿。" },
    {},
  );
  const done = await office.readMission(s.id);
  assert.equal(done.phase, "drafted");
  assert.equal(done.verification, undefined);
  assert.equal(
    await office.candidateText(done, done.result.source),
    "这是草稿。",
  );
});
test("iOS playbook routes to named author, cross reviewer, QA and PR inbox; refuses double booking", async (t) => {
  const { bindings } = await import("../src/bot-native.mjs"),
    { create, run } = await import("../src/company.mjs"),
    { direction } = await import("../examples/demo.mjs"),
    { runDir, sha, save } = await import("../src/files.mjs"),
    { PNG } = await import("pngjs");
  await office.seedTeam();
  await assert.rejects(bindings({ ios: "engineer-a", platform: "engineer-a" }));
  await assert.rejects(bindings({ qa: "engineer-a" }));
  await assert.rejects(bindings({ cto: "engineer-b" }));
  const mission = await office.createMission({
    goal: direction,
    purpose: "trial",
  });
  const bindingsList = [
    ["ios", "engineer-a"],
    ["platform", "engineer-b"],
    ["qa", "qa"],
  ];
  await applyTurn(
    mission.id,
    await office.readBot("lead"),
    mission.mail[0],
    {
      action: "staff",
      to: "ios",
      text: "分开实现、交叉评审和验收",
      items: bindingsList.map(([criterion, evidence]) => ({
        criterion,
        evidence,
      })),
    },
    {},
  );
  const s = await create(direction, "demo", {}, [], "", {
    originMission: mission.id,
    botTeam: (await office.readMission(mission.id)).iosBindings,
  });
  await office.changeMission(mission.id, (g) => (g.nativeProject = s.id));
  const dir = runDir(s.id);
  const check = async (state, where, bytes) => {
    await save(join(where, "tested-source.zip"), bytes);
    const rows = await Promise.all(
      [...state.acceptance.criteria, ...state.walkPlan.scenarios].map(
        async (c, i) => {
          const screenshot = "case-" + (i + 1) + ".png";
          await save(
            join(where, screenshot),
            PNG.sync.write(new PNG({ width: 2, height: 2 })),
          );
          return {
            id: c.id,
            requirement: c.requirement,
            screenshot,
            passed: true,
          };
        },
      ),
    );
    return {
      passed: true,
      device: "contract test double",
      checks: rows.slice(0, state.acceptance.criteria.length),
      scenarios: rows.slice(state.acceptance.criteria.length),
      sourceHash: sha(bytes),
    };
  };
  const result = await run(s.id, { check, log: () => {} });
  assert.equal(result.phase, "ready");
  const { json } = await import("../src/files.mjs");
  const delivery = (lane, key) =>
    json(join(dir, "employees", lane, key, "delivery.json"));
  const ui = await delivery("ios", "ui-v2"),
    review = await delivery("platform", "reviewUI-v2"),
    qa = await delivery("qa", "verify-v2"),
    ack = await delivery("ios", "readUI-reviewUI-v2");
  assert.equal(ui.botId, "engineer-a");
  const { missionView, missionArtifact } = await import(
    "../src/mission-result.mjs"
  );
  const view = await missionView(mission.id);
  assert.equal(view.delivery.status, "trial_verified");
  assert.equal(view.delivery.store, null);
  assert.equal(view.delivery.growth, "未衡量");
  assert.equal(view.native.outcome.driver, "demo");
  const source = await missionArtifact(mission.id);
  assert.equal(source.extension, ".zip");
  assert.equal(sha(source.data), result.digest);
  await writeFile(join(dir, "release/source.zip"), "tampered");
  assert.equal((await missionView(mission.id)).delivery.status, "invalid");
  await assert.rejects(missionArtifact(mission.id));
  assert.equal(ack.workerPid, ui.workerPid);
  assert.equal(review.botId, "engineer-b");
  assert.equal(qa.botId, "qa");
  assert.equal(new Set([qa.workerPid, ui.workerPid, review.workerPid]).size, 3);
  await until(async () => !(await office.listBots()).some((b) => b.online));
});
test("a CEO goal routes once to a real iOS project with its original purpose; waiting on product or release is not completion", async () => {
  const { nativeIntake } = await import("../src/bot-intake.mjs");
  const { readRun } = await import("../src/company.mjs");
  await office.seedTeam();
  const bot = await office.readBot("lead");
  const s = await office.createMission({
    lead: "lead",
    members: ["engineer-a", "engineer-b", "qa"],
    goal: "全新离线 iPhone App",
    files: [new File(["仅合成材料"], "brief.txt")],
  });
  const d = {
    action: "route",
    to: "ios",
    text: "需要 iPhone 模拟器验收",
    items: [
      { criterion: "ios", evidence: "engineer-a" },
      { criterion: "platform", evidence: "engineer-b" },
      { criterion: "qa", evidence: "qa" },
    ],
  };
  await applyTurn(s.id, bot, s.mail[0], d, {});
  const state = await office.readMission(s.id);
  const notices = [];
  const first = nativeIntake((id) => notices.push(id));
  await first.accept(state);
  await first.accept(state);
  const restart = nativeIntake((id) => notices.push(id));
  await restart.accept(state);
  const after = await office.readMission(s.id),
    project = await readRun(after.nativeProject);
  assert.deepEqual(notices, [project.id, project.id]);
  assert.equal(after.result, undefined);
  assert.equal(project.autoDispatch, true);
  assert.equal(project.purpose, "product");
  assert.equal(project.direction, s.goal);
  assert.equal(project.attachments[0].name, "brief.txt");
  assert.equal(project.originMission, s.id);
  assert.equal(project.botTeam.qa, "qa");
  first.close();
  restart.close();
});

test("one goal appoints a team from enabled employees; a manual roster, disabled employees and independent review cannot be bypassed", async () => {
  await office.seedTeam();
  const lead = await office.readBot("lead");
  const extra = await office.registerBot({
    id: "extra-writer",
    name: "额外作者",
    skills: "文字编辑",
    grants: ["write"],
  });
  const a = await office.createMission({ goal: "交付统计函数" });
  assert.deepEqual(a.members, [lead.id]);
  assert.equal(a.mail[0].kind, "staff");
  const post = (items) =>
    applyTurn(
      a.id,
      lead,
      a.mail[0],
      { action: "staff", to: "module", text: "按测试职责分工", items },
      {},
    );
  const pick = (...ids) =>
    ids.map((id) => ({ evidence: id, criterion: "负责本岗" }));
  await assert.rejects(post(pick("engineer-a", "qa")), /独立/);
  await office.setBot(extra.id, { enabled: false });
  await assert.rejects(post(pick(extra.id, "engineer-b", "qa")), /停用/);
  assert.deepEqual((await office.readMission(a.id)).members, ["lead"]);
  await post(pick("engineer-a", "engineer-b", "qa"));
  const selected = await office.readMission(a.id);
  assert.equal(selected.staffing.assigned, true);
  assert.equal(selected.mail[1].to, "lead");
  assert.equal(selected.members.includes(extra.id), false);
  const manual = await office.createMission({
    goal: "限定只有我指定的成员",
    lead: "lead",
    members: [],
  });
  await assert.rejects(
    applyTurn(
      manual.id,
      lead,
      manual.mail[0],
      {
        action: "staff",
        to: "module",
        text: "不能扩编",
        items: pick("engineer-a", "engineer-b", "qa"),
      },
      {},
    ),
  );
});

test("native goals report and reply on the original goal; no stale answer, wrong project, or fictitious release is accepted", async () => {
  const { create, readRun, writeRun } = await import("../src/company.mjs");
  const { missionView, missionArtifact, replyToMission, missionSummaries } =
    await import("../src/mission-result.mjs");
  await office.seedTeam();
  const lead = await office.readBot("lead"),
    s = await office.createMission({ goal: "主动交回 App 结果" });
  await applyTurn(
    s.id,
    lead,
    s.mail[0],
    {
      action: "staff",
      to: "ios",
      text: "离线 iPhone 产品",
      items: [
        { criterion: "ios", evidence: "engineer-a" },
        { criterion: "platform", evidence: "engineer-b" },
      ],
    },
    {},
  );
  const p = await create(s.goal, "demo", {}, [], "", {
    purpose: "trial",
    originMission: s.id,
  });
  await office.changeMission(s.id, (g) => (g.nativeProject = p.id));
  p.phase = "blocked";
  p.reason = "待确认输入范围";
  await writeRun(p);
  const d = (await missionView(s.id)).delivery,
    notifications = [];
  assert.equal(d.status, "needs_decision");
  assert.equal(d.artifact, undefined);
  await assert.rejects(missionArtifact(s.id));
  const row = (await missionSummaries()).find((x) => x.id === s.id);
  assert.equal(row.nativePhase, "blocked");
  assert.equal(row.needs, "decision");
  p.reason = "新问题";
  await writeRun(p);
  await assert.rejects(
    replyToMission(s.id, { ...d.reply, answer: "此前的答复" }, () =>
      notifications.push(p.id),
    ),
    /改变/,
  );
  const q = (await missionView(s.id)).delivery.reply;
  const answer = { ...q, answer: "继续本项目原约定范围" };
  await replyToMission(s.id, answer, (id) => notifications.push(id));
  await assert.rejects(
    replyToMission(s.id, answer, () => notifications.push(p.id)),
    /改变/,
  );
  assert.deepEqual(notifications, [p.id]);
  const reopened = await readRun(p.id);
  assert.equal(reopened.ceoReply.question, "新问题");
  assert.equal(reopened.phase, "charter");
  p.phase = "ready";
  await writeRun(p);
  assert.equal((await missionView(s.id)).delivery.status, "invalid");
  await assert.rejects(missionArtifact(s.id));
  p.originMission = "another";
  await writeRun(p);
  assert.equal((await missionView(s.id)).resultValid, false);
  await assert.rejects(missionArtifact(s.id), /来源/);
});
