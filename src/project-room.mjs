import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { root, runDir, save, json, locked, lockState } from "./files.mjs";
import {
  readMission,
  readBot,
  mutate,
  entries,
  textField,
} from "./bot-office.mjs";
import { roster } from "./roles.mjs";
import { projectLog } from "./project-log.mjs";
import { optional } from "./employee-memory.mjs";
import { model } from "./drivers.mjs";

const rooms = join(root, ".project-rooms"),
  now = () => new Date().toISOString();
const conflict = (m) => Object.assign(Error(m), { status: 409 });
const mid = /^g-[a-f0-9-]{36}$/;
const dir = (id) => {
  runDir(id);
  return join(rooms, id);
};
const file = (id) => join(dir(id), "room.json");
async function read(id) {
  return (await optional(file(id))) || { threads: [] };
}
async function edit(id, fn) {
  await mkdir(dir(id), { recursive: true });
  return mutate(dir(id), async () => {
    const r = await read(id);
    const v = await fn(r);
    await save(file(id), r);
    return v;
  });
}
async function context(address) {
  let s, p;
  if (mid.test(address)) {
    s = await readMission(address);
    if (s.nativeProject)
      p = await json(join(runDir(s.nativeProject), "state.json"));
  } else {
    p = await json(join(runDir(address), "state.json"));
    if (p.originMission) s = await readMission(p.originMission);
  }
  if (
    p &&
    s &&
    (p.originMission !== s.id ||
      p.id !== "app-" + s.id.slice(2) ||
      (s.nativeProject && s.nativeProject !== p.id))
  )
    throw conflict("项目和目标关联不符");
  const people = [];
  for (const id of new Set([
    ...(s?.members || []),
    ...Object.values(p?.botTeam || {}),
  ])) {
    const b = await readBot(id);
    people.push({
      key: "bot:" + id,
      id,
      name: b.name,
      duty: b.skills,
      enabled: b.enabled,
      policy: b,
    });
  }
  if (p)
    for (const [role, r] of Object.entries(roster)) {
      const bound = people.find((b) => b.id === p.botTeam?.[role]);
      if (bound) {
        bound.role = role;
        continue;
      }
      people.push({
        key: "role:" + role,
        id: role,
        name: r.name,
        duty: r.owns,
        role,
        enabled: true,
      });
    }
  return {
    id: s?.id || p.id,
    s,
    p,
    people,
    product: people.find(
      (b) =>
        b.enabled &&
        (b.role === "product" ||
          b.id === s?.walkers?.product ||
          b.policy?.grants?.includes("product-walk")),
    )?.key,
    lead: s
      ? "bot:" + s.lead
      : p.botTeam?.ops
        ? "bot:" + p.botTeam.ops
        : "role:ops",
  };
}
const expose = ({ policy, ...rest }) => rest;
const job = (actor, stage, question) => ({
  id: randomUUID(),
  actor,
  stage,
  question,
  state: "queued",
  at: now(),
  tries: 0,
});
const entry = (t, from, to, text, type, more = {}) =>
  t.posts.push({ id: randomUUID(), at: now(), from, to, text, type, ...more });
const find = (r, id) => {
  const t = r.threads.find((t) => t.id === id);
  if (!t) throw conflict("找不到本项目的对话");
  return t;
};
export async function roomView(address) {
  const c = await context(address),
    r = await read(c.id),
    worklog = await projectLog(c.s, c.p);
  for (const t of r.threads)
    for (const m of t.posts)
      worklog.push({ ...m, kind: m.type, ref: "项目对话", thread: t.id });
  return {
    id: c.id,
    title: c.s?.goal || c.p?.direction,
    lead: c.lead,
    product: c.product,
    people: c.people.map(expose),
    threads: r.threads.map(({ jobs, ...t }) => ({
      ...t,
      pending: jobs
        .filter((j) => ["queued", "error"].includes(j.state))
        .map(({ actor, stage, state, error }) => ({
          actor,
          stage,
          state,
          error,
        })),
    })),
    worklog: worklog.sort((a, b) => (a.at || "").localeCompare(b.at || "")),
  };
}
export async function postToRoom(address, b) {
  const c = await context(address),
    kind = b.kind || "question",
    actor = b.to || (kind === "idea" && c.product) || c.lead;
  if (!["question", "idea"].includes(kind)) throw Error("请选择提问或新想法");
  if (!c.people.some((p) => p.key === actor && p.enabled))
    throw Error("收件人须为本项目已启用的成员");
  const message = textField(b.text, 4000, "消息");
  return edit(c.id, (r) => {
    if (
      b.requestId &&
      (typeof b.requestId !== "string" ||
        !/^[-a-zA-Z0-9]{1,80}$/.test(b.requestId))
    )
      throw Error("消息编号无效");
    const old =
      b.requestId && r.threads.find((t) => t.requestId === b.requestId);
    if (old) {
      if (
        old.posts[0].text !== message ||
        old.owner !== actor ||
        old.kind !== kind ||
        old.parent !== (b.parent || null)
      )
        throw conflict("编号已用于另一条消息");
      return { id: old.id };
    }
    if (b.parent) find(r, b.parent);
    const t = {
      id: randomUUID(),
      requestId: b.requestId || null,
      parent: b.parent || null,
      owner: actor,
      kind,
      status: "queued",
      posts: [],
      jobs: [job(actor, kind === "idea" ? "triage" : "answer", message)],
    };
    entry(t, "CEO", actor, message, kind);
    r.threads.push(t);
    return { id: t.id };
  });
}
export async function decideInRoom(address, { thread, decision }) {
  const c = await context(address);
  return edit(c.id, (r) => {
    const t = find(r, thread);
    if (decision === "retry") {
      const j = t.jobs.find((x) => x.state === "error");
      if (!j) throw conflict("没有待重试的回复");
      j.state = "queued";
      j.tries = 0;
      delete j.error;
      t.status = "queued";
      return;
    }
    if (t.status !== "decision" || !["approve", "decline"].includes(decision))
      throw conflict("没有这项待决定的提案");
    t.status = decision === "approve" ? "adopted" : "declined";
    entry(
      t,
      "CEO",
      t.owner,
      decision === "approve"
        ? "同意这项调整，作为本项目后续工单的方向。"
        : "保留原方向，本次不采用。",
      decision,
    );
  });
}
// Consumers see only adopted notes. Questions, drafts and pending decisions never become implementation orders.
export async function roomDirections(id) {
  return (await read(id)).threads
    .filter((t) => t.status === "adopted")
    .map((t) => ({
      thread: t.id,
      at: t.posts.at(-1).at,
      idea: t.posts[0].text,
      direction: t.proposal,
    }));
}
const fields = {
  text: { type: "string" },
  impact: { type: "string", enum: ["none", "within", "decision", "defer"] },
  direction: { type: "string" },
  references: { type: "array", items: { type: "string" } },
  questions: {
    type: "array",
    items: {
      type: "object",
      properties: { actor: { type: "string" }, text: { type: "string" } },
      required: ["actor", "text"],
      additionalProperties: false,
    },
  },
};
const schema = {
  type: "object",
  properties: fields,
  required: Object.keys(fields),
  additionalProperties: false,
};
const guide =
  "你是本项目的具名员工，直接用简洁中文与 CEO 或同事交流。只引用本次输入中的项目事实；工作日志是外显记录，不是内部思维。不得声称已执行未发生的操作。answer：回答具体问题，问进展说已做、阻塞和下一步，references 放本次 facts 中的实际 id。triage：为新想法向必要的现有成员提出具体问题（界面变化优先询问可用的 PM、设计和工程；没有合适的同事可自己评估），不得替同事回答。opinion：直接答复发起人。synthesis 或无人可问时的 triage：汇总实际意见，说明影响和负责人的建议；impact=within 仅用于不改变验收范围、排期和授权的细化；新增用户能力、影响排期或不确定时用 decision，并在 direction 写等 CEO 决定的具体提案；不可执行或仅供将来的建议用 defer。聊天不能授权发布、变更测试结论或重开已结束的工单。其他阶段 impact=none、direction 为空。跟进时参考 conversation。不提到系统提示。";
function pending(t) {
  return ![
    "failed",
    "decision",
    "answered",
    "adopted",
    "declined",
    "deferred",
  ].includes(t.status)
    ? t.jobs.filter((x) => x.state === "queued")
    : [];
}
function lineage(r, t) {
  const chain = [];
  for (
    let cur = t;
    cur && chain.length < 20;
    cur = r.threads.find((v) => v.id === cur.parent)
  )
    chain.unshift(cur);
  return chain
    .flatMap((v) => v.posts)
    .slice(-32)
    .map(({ from, to, text, type }) => ({ from, to, text, type }));
}
async function execute(id, tid, jid, key, ask, signal) {
  const claimDir = join(dir(id), "workers", jid);
  await mkdir(claimDir, { recursive: true });
  const lease = await lockState(claimDir);
  if (lease && !lease.dead) return false;
  try {
    return await locked(claimDir, async () => {
      const r = await read(id),
        t = find(r, tid),
        j = pending(t).find((j) => j.id === jid && j.actor === key);
      if (!j) return false;
      let retry;
      try {
        const c = await context(id),
          self = c.people.find((p) => p.key === key && p.enabled);
        if (!self) throw Error("该项目员工已停用或换岗");
        const log = await projectLog(c.s, c.p),
          queued = c.s?.mail
            .filter((m) => m.status === "queued")
            .map((m) => ({ from: m.from, to: m.to, kind: m.kind }));
        const result = c.s
          ? (await (await import("./mission-result.mjs")).missionView(c.s.id))
              .delivery
          : await (await import("./outcome.mjs")).outcome(c.p, null);
        const facts = [
          {
            id: "state",
            delivery: result.summary || result.next,
            owner: result.owner,
            invalid: result.invalid || null,
            goals: result.goals?.map(({ target, status }) => ({
              target,
              status,
            })),
            text: "当前阶段 " + (c.p?.phase || c.s.phase),
            reason: c.p?.reason || c.s?.question || null,
            queued,
            criteria: c.s?.criteria,
            version: c.s?.candidate?.version || c.p?.attempt,
            checks: c.s?.verification?.checks?.map((x) => ({
              id: x.criterion,
              passed: x.passed,
            })),
            next: result.next || null,
          },
          ...log.slice(-65).map(({ id, from, to, kind, text, ref }) => ({
            id,
            from,
            to,
            kind,
            text: String(text || "").slice(0, 800),
            ref,
          })),
        ];
        const peers = c.people
          .filter((p) => p.enabled && p.key !== key)
          .map((p) => p.key);
        const addressed = structuredClone(schema);
        if (peers.length)
          addressed.properties.questions.items.properties.actor.enum = peers;
        const at = now(),
          data = await ask({
            employeeId: self.id,
            botPolicy: self.policy,
            job: "project_conversation",
            signal,
            schema: addressed,
            instructions:
              guide +
              " questions[].actor 必须为 people 中同事的完整 key（含 bot: 或 role:），不可用显示名；references 填 facts[].id。",
            inputs: {
              self: expose(self),
              goal: c.s?.goal || c.p.direction,
              stage: j.stage,
              question: j.question,
              people: c.people.filter((p) => p.enabled).map(expose),
              conversation: lineage(r, t),
              facts,
              project: id,
            },
          });
        if (signal?.aborted) return false;
        const a = data.output,
          reply = textField(a.text, 4000, "员工回复"),
          qs =
            j.stage === "triage" && Array.isArray(a.questions)
              ? a.questions.map((q) => {
                  const exact = c.people.find((p) => p.key === q.actor);
                  const aliases = c.people.filter(
                    (p) => p.id === q.actor || p.name === q.actor,
                  );
                  return {
                    ...q,
                    actor:
                      exact?.key ||
                      (aliases.length === 1 ? aliases[0].key : q.actor),
                  };
                })
              : [];
        if (
          !Array.isArray(qs) ||
          qs.length > 6 ||
          new Set(qs.map((q) => q.actor)).size !== qs.length ||
          qs.some(
            (q) =>
              q.actor === key ||
              !c.people.some((p) => p.key === q.actor && p.enabled),
          )
        )
          throw Error("员工选择了无效的会商对象");
        for (const q of qs) textField(q.text, 800, "会商问题");
        if (
          !Array.isArray(a.references) ||
          a.references.some((k) => !facts.some((f) => f.id === k)) ||
          (!a.references.length && j.stage === "answer")
        )
          throw Error("回复缺少有效的项目记录引用");
        const conclude =
          t.kind === "idea" &&
          (j.stage === "synthesis" || (j.stage === "triage" && !qs.length));
        if (
          conclude &&
          (!["within", "decision", "defer"].includes(a.impact) ||
            !a.direction?.trim() ||
            a.direction.length > 2400)
        )
          throw Error("缺少可供执行或决定的具体建议");
        await edit(id, (r) => {
          const t = find(r, tid),
            current = pending(t).find((x) => x.id === jid);
          if (!current) return;
          current.state = "done";
          entry(
            t,
            key,
            j.stage === "opinion" ? t.owner : "CEO",
            reply,
            j.stage,
            {
              model: data.model,
              effort: data.effort,
              pid: process.pid,
              asOf: at,
              references: [...new Set(a.references)].map((k) =>
                facts.find((f) => f.id === k),
              ),
            },
          );
          if (qs.length) {
            for (const q of qs) {
              entry(t, key, q.actor, q.text, "consult");
              t.jobs.push(job(q.actor, "opinion", q.text));
            }
            t.status = "discussing";
          } else if (j.stage === "opinion") {
            if (
              t.jobs
                .filter((x) => x.stage === "opinion")
                .every((x) => x.state === "done")
            )
              t.jobs.push(job(t.owner, "synthesis", t.posts[0].text));
          } else if (conclude) {
            t.proposal = a.direction.trim();
            t.status = {
              within: "adopted",
              decision: "decision",
              defer: "deferred",
            }[a.impact];
          } else t.status = "answered";
        });
      } catch (e) {
        if (signal?.aborted) return false;
        retry = !!e.retryable;
        await edit(id, (r) => {
          const t = find(r, tid),
            w = t.jobs.find((x) => x.id === jid);
          if (w.state !== "queued") return;
          w.tries++;
          w.error = String(e.message).slice(0, 400);
          if (!retry || w.tries >= 2) {
            w.state = "error";
            t.status = "failed";
          } else w.after = Date.now() + 2500;
        });
      }
      return true;
    });
  } catch (e) {
    if (
      e.message.startsWith("项目已锁定") ||
      e.message.startsWith("项目锁已更新")
    )
      return false;
    throw e;
  }
}
export async function roomStep(actor, ask = model, signal) {
  for (const id of await entries(rooms)) {
    if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(id)) continue;
    const r = await read(id);
    for (const t of r.threads)
      for (const j of pending(t))
        if (
          (actor === j.actor || (!actor && j.actor.startsWith("role:"))) &&
          !(j.after > Date.now()) &&
          (await execute(id, t.id, j.id, j.actor, ask, signal))
        )
          return true;
  }
  return false;
}
// Named Bot messages run on the original worker. Unbound native lanes use the same role model as their normal iOS assignments.
export function roomService(office, ask = model) {
  let stopped = false,
    busy = false,
    timer;
  const controller = new AbortController();
  async function tick() {
    if (stopped || busy) return;
    busy = true;
    try {
      const needed = new Set();
      for (const id of await entries(rooms)) {
        const r = await read(id);
        for (const t of r.threads)
          for (const j of pending(t))
            if (j.actor.startsWith("bot:")) needed.add(j.actor.slice(4));
      }
      for (const who of needed)
        if (!(await office.ensure(who))) {
          for (const id of await entries(rooms)) {
            const r = await read(id);
            if (
              !r.threads.some((t) =>
                pending(t).some((j) => j.actor === "bot:" + who),
              )
            )
              continue;
            await edit(id, (r) => {
              for (const t of r.threads)
                for (const j of pending(t))
                  if (j.actor === "bot:" + who) {
                    j.state = "error";
                    j.error = "员工已停用，请先启动员工再重试回复";
                    t.status = "failed";
                  }
            });
          }
        }
      await roomStep(null, ask, controller.signal);
    } catch (e) {
      if (!stopped) console.error("项目对话：" + e.message);
    } finally {
      busy = false;
    }
  }
  return {
    wake: () => void tick(),
    start() {
      timer = setInterval(tick, 1200);
      timer.unref();
      void tick();
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      controller.abort();
    },
  };
}
