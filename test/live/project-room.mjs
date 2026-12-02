// Real local Maestro, isolated company, no email, production project, store or publishing.
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
const base =
  process.argv[2] || (await mkdtemp(join(tmpdir(), "eve-room-live-")));
process.env.EVE_HOME = join(base, "runs");
const { loadSettings } = await import("../../src/desk-settings.mjs");
await loadSettings();
const { seedTeam, createMission, readMission, missions } = await import(
  "../../src/bot-office.mjs"
);
await seedTeam();
const mission = process.argv[2]
  ? await readMission((await missions())[0])
  : await createMission({
      lead: "lead",
      members: ["engineer-a", "engineer-b", "qa"],
      format: "module",
      goal: "交付一个同步 JS 纯函数：从明信片输入中仅返回非空字符串 greeting 字段组成的对象。额外字段不得输出，无问候返回空对象。请同行评审并实际测试。",
    });
const { deskServer } = await import("../../src/desk.mjs");
const server = deskServer();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = "http://127.0.0.1:" + server.address().port,
  path = "/api/rooms/" + mission.id;
async function api(suffix, body) {
  const res = await fetch(
    url + path + suffix,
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
  const data = await res.json();
  assert.ok(res.ok, data.error);
  return data;
}
console.log(JSON.stringify({ base, url, mission: mission.id }));
try {
  const prior = (await api("")).threads;
  for (const t of prior.filter((t) => t.status === "failed"))
    await api("/decision", { thread: t.id, decision: "retry" });
  const status =
    prior.find((t) => t.kind === "question") ||
    (await api("", {
      requestId: "smoke-status",
      kind: "question",
      text: "目前做到哪一步了？请根据项目已有记录简短回答，哪些事还没有验收？",
    }));
  const idea =
    prior.find((t) => t.kind === "idea") ||
    (await api("", {
      requestId: "smoke-idea",
      kind: "idea",
      text: "我想新增自动翻译明信片，并把交付提前一周。请先征询工程师 A 的实现意见、QA 的验收意见，在这里讨论影响，等我决定，不要直接做。",
    }));
  let result, prev;
  const end = performance.now() + 12 * 60_000;
  while (performance.now() < end) {
    const r = await api("");
    const state = r.threads.map((t) => [
      t.status,
      t.posts.length,
      t.pending.map((j) => j.error || j.actor),
    ]);
    if (JSON.stringify(state) !== prev) {
      console.log(JSON.stringify(state));
      prev = JSON.stringify(state);
    }
    if (r.threads.some((t) => t.status === "failed"))
      throw Error("员工回复失败：" + prev);
    if (
      r.threads.find((t) => t.id === status.id)?.status === "answered" &&
      r.threads.find((t) => t.id === idea.id) &&
      ["decision", "declined"].includes(
        r.threads.find((t) => t.id === idea.id).status,
      )
    ) {
      result = r;
      break;
    }
    await wait(1000);
  }
  assert.ok(result, "未获得实际答复和待决定提案");
  const t = result.threads.find((t) => t.id === idea.id),
    q = result.threads.find((t) => t.id === status.id);
  assert.ok(q.posts[1].references.length);
  assert.ok(t.posts.filter((m) => m.type === "opinion").length >= 2);
  assert.ok(
    new Set(t.posts.filter((m) => m.model).map((m) => m.pid)).size >= 3,
  );
  assert.ok(result.worklog.some((m) => m.kind === "consult"));
  assert.ok(result.worklog.some((m) => m.kind === "opinion"));
  if (t.status === "decision")
    await api("/decision", { thread: idea.id, decision: "decline" });
  const followup = await api("", {
    parent: t.id,
    to: "bot:qa",
    kind: "question",
    requestId: "qa-follow-up",
    text: "请回顾刚才的翻译提案：CEO最后选择了什么？翻译已经开发或验收了吗？",
  });
  let done;
  for (const end = performance.now() + 10 * 60_000; performance.now() < end; ) {
    done = await api("");
    const f = done.threads.find((x) => x.id === followup.id);
    if (f.status === "failed")
      throw Error("QA 追问未收到答复：" + f.pending[0].error);
    if (f.status === "answered") {
      assert.equal(f.posts.at(-1).from, "bot:qa");
      assert.ok(f.posts.at(-1).references.length);
      break;
    }
    await wait(1000);
  }
  assert.equal(
    done.threads.find((x) => x.id === followup.id).status,
    "answered",
  );
  assert.equal(done.threads.find((t) => t.id === idea.id).status, "declined");
  await writeFile(
    join(base, "proof.json"),
    JSON.stringify(
      { id: done.id, threads: done.threads, worklog: done.worklog },
      null,
      2,
    ),
  );
  console.log("PASS " + join(base, "proof.json"));
} finally {
  await new Promise((r) => server.close(r));
}
