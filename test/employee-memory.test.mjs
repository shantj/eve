import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const dir = await mkdtemp(join(tmpdir(), "eve-people-"));
process.env.EVE_HOME = join(dir, "runs");
const { create, run, learn } = await import("../src/company.mjs");
const { profile, recall } = await import("../src/employee-memory.mjs");
const { roster } = await import("../src/roles.mjs");
const { runDir } = await import("../src/files.mjs");

test("A teaches B; B cites a real change, revises a repeated mistake, and C receives only the new method after restart", async (t) => {
  let project = "A",
    invent = true,
    badReflection = false;
  const seen = [];
  const outputFor = (kind, input) => {
    if (kind === "charter") {
      const result = {
        audience: "会议用户",
        outcome: "一键接通视频",
        metric: "对方实际接听",
        scope: ["核对第三方会议的实际接通状态"],
        exclusions: ["SOURCE-ONLY-PRIVATE-CONTEXT"],
        blocker: "缺少第三方视频接通的验证记录",
      };
      if (input.employeeContext.memories.length)
        result.experienceUse = input.employeeContext.memories.map((m) => ({
          id: m.id,
          status: project === "C" ? "skipped" : "applied",
          reason: "先核对实际接听，不能把打开页面算完成",
          quote:
            project === "C"
              ? ""
              : invent
                ? "这句话不在新交付中"
                : result.scope[0],
        }));
      seen.push([project, structuredClone(input.employeeContext)]);
      return result;
    }
    assert.equal(kind, "reflect_ops");
    if (project === "C") return { lessons: [] };
    const m = input.materials.find((x) => x.key === "charter");
    const revise = input.prior[0]?.id || "";
    return {
      lessons: [
        {
          sourceKey: m.key,
          quote: badReflection
            ? "捏造的历史证据"
            : m.excerpts.find((x) => x.includes("验证记录")),
          lesson: "进入页面不能证明通话已接通",
          title: "核对第三方会议终点",
          when: "跨应用视频会议",
          tags: ["第三方", "会议"],
          steps: [
            revise ? "在对端核对实际接听并保存记录" : "记录系统受理与实际接通",
          ],
          check: "检查接收方状态",
          relation: revise ? "repeated" : "new",
          failureQuote: revise ? input.incidents[0].text : "",
          revise,
          revisionReason: revise ? "仅记录受理仍无法验收，增加对端检验" : "",
        },
      ],
    };
  };
  const srv = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    try {
      const j = JSON.parse(body),
        input = JSON.parse(j.messages[1].content);
      const out = outputFor(j.response_format.json_schema.name, input);
      res.end(
        JSON.stringify({
          model: "integration-test",
          choices: [{ message: { content: JSON.stringify(out) } }],
        }),
      );
    } catch (e) {
      res.writeHead(500).end(e.message);
    }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  process.env.EVE_MODEL_URL = "http://127.0.0.1:" + srv.address().port + "/v1";
  t.after(async () => {
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
    await rm(dir, { recursive: true, force: true });
  });
  const direction = "给用户做一键进入第三方会议的工具";
  const a = await create(direction);
  await run(a.id, { log: () => {} });
  const ap = await profile("ops");
  assert.equal(ap.records.length, 1);
  const original = ap.records[0];
  assert.equal(original.project, a.id);
  assert.equal(original.sourceKey, "charter");
  assert.equal(ap.uses.length, 0);
  for (const who of Object.keys(roster)) {
    const p = await profile(who);
    assert.equal(p.employeeId, "eve:" + who);
    assert.ok(p.starter.steps.length && p.starter.check);
    if (who !== "ops") assert.equal(p.records.length, 0);
  }
  project = "B";
  const b = await create(direction);
  await assert.rejects(run(b.id, { log: () => {} }), /实际加载/);
  assert.equal((await profile("ops")).uses.length, 0);
  invent = false;
  badReflection = true;
  const end = await run(b.id, { log: () => {} });
  assert.equal(end.phase, "blocked");
  let p = await profile("ops");
  assert.equal(p.uses.length, 1);
  assert.equal(p.records.length, 1);
  const report = JSON.parse(
    await readFile(join(runDir(b.id), "experience", "review.json")),
  );
  assert.equal(report.people.ops.status, "retry");
  assert.equal(report.people.qa.status, "no_work");
  badReflection = false;
  assert.equal((await learn(b.id)).complete, true);
  await learn(b.id);
  p = await profile("ops");
  assert.equal(p.records.length, 2);
  const updated = p.records.find((r) => r.active);
  assert.equal(updated.version, 2);
  assert.equal(updated.revises, original.id);
  assert.equal(updated.relation, "repeated");
  assert.equal(updated.failure.source, "项目停工原因");
  assert.notDeepEqual(updated.skill.steps, original.skill.steps);
  assert.ok(
    seen
      .filter((x) => x[0] === "B")
      .every((x) => x[1].memories[0].id === original.id),
  );
  const bSnapshot = await recall(b, "ops", "charter", "charter", {});
  assert.equal(bSnapshot.memories[0].version, 1);
  assert.ok(!JSON.stringify(bSnapshot).includes("SOURCE-ONLY-PRIVATE-CONTEXT"));
  project = "C";
  const c = await create(direction);
  const fresh = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import{profile}from'./src/employee-memory.mjs';console.log((await profile('ops')).records.find(r=>r.active).version)",
    ],
    { encoding: "utf8" },
  );
  assert.equal(fresh.trim(), "2");
  await run(c.id, { log: () => {} });
  const cSnap = seen.find((x) => x[0] === "C")[1];
  assert.deepEqual(
    cSnap.memories.map((m) => m.id),
    [updated.id],
  );
  assert.equal(
    (await profile("ops")).uses.find((u) => u.project === c.id).items[0].status,
    "skipped",
  );
  const demo = await create(direction, "demo");
  assert.deepEqual(
    (await recall(demo, "ops", "charter", "charter", {})).memories,
    [],
  );
  await assert.rejects(learn(demo.id));
  assert.equal((await profile("ops")).records.length, 2);
});
