import { access } from "node:fs/promises";
import { join } from "node:path";
import { readAuthorThread } from "./review-mail.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { runDir, save, sha, json } from "./files.mjs";
import { botDir, entries, readBot, wakeBot } from "./bot-office.mjs";
import { jobs } from "./roles.mjs";
import { deliver } from "./drivers.mjs";
import { optional, validateReflection } from "./employee-memory.mjs";
// Lanes authorize a project job (never an upload or store submission). A binding cannot sign for two lanes.
export const laneGrants = {
  ops: ["lead"],
  product: ["write"],
  growth: ["write"],
  design: ["write"],
  cto: ["review", "approve"],
  ios: ["write", "review"],
  platform: ["write", "review"],
  qa: ["verify"],
  release: ["write"],
};
export async function bindings(value) {
  if (value == null || value === "") return {};
  const v = typeof value === "string" ? JSON.parse(value) : value;
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("项目岗位绑定无效");
  const used = new Set();
  for (const [lane, id] of Object.entries(v)) {
    if (!Object.hasOwn(laneGrants, lane) || used.has(id))
      throw Error("每个 iOS 岗位须由独立身份承担");
    used.add(id);
    const bot = await readBot(id);
    if (!bot.enabled || !laneGrants[lane].every((g) => bot.grants.includes(g)))
      throw Error(lane + " 所选 Bot 已停用或缺少权限");
  }
  return v;
}
const pending = (id) => join(botDir(id), "native");
export async function routeNative(project, task, service) {
  const lane = jobs[task.kind].owner,
    id = project.botTeam[lane],
    ref = sha(JSON.stringify([project.id, lane, task.key]));
  const folder = join(pending(id), ref);
  const { dir, validateOutput, ...fields } = task;
  const request = join(folder, "request.json"),
    result = join(folder, "result.json");
  const old = await optional(request);
  const fingerprint = sha(JSON.stringify(fields));
  if (old && old.fingerprint !== fingerprint) throw Error("已派工单发生变化");
  if (!old) {
    const { name, skills, model, effort } = await readBot(id);
    await save(request, {
      project: project.id,
      bot: id,
      policy: { id, name, skills, model, effort },
      fingerprint,
      ...fields,
    });
  } else if ((await optional(result))?.error) {
    const { unlink } = await import("node:fs/promises");
    await unlink(result).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
  if (!(await service.ensure(id)))
    throw Error("请先启动项目成员 " + id + "，再继续项目");
  await wakeBot(id);
  const end = Date.now() + 10 * 60 * 1000;
  while (Date.now() < end) {
    const r = await optional(result);
    if (r) {
      if (r.error)
        throw Object.assign(Error(r.error), {
          retryable: r.retryable,
          needsDecision: r.needsDecision,
        });
      if (validateOutput) validateOutput(r.output);
      return r.output;
    }
    if (service.stopped)
      throw Object.assign(Error("交付等待已暂停，恢复后读取原工单"), {
        retryable: true,
      });
    if (!(await readBot(id)).enabled)
      throw Error(id + " 已暂停，启动后可继续项目。");
    await delay(250);
  }
  throw Object.assign(Error("Bot 工单尚未返回，可从原阶段继续。"), {
    retryable: true,
  });
}
export async function nativeStep(id) {
  for (const ref of await entries(pending(id))) {
    if (!/^[a-f0-9]{64}$/.test(ref)) continue;
    const dir = join(pending(id), ref),
      path = join(dir, "result.json");
    try {
      await access(path);
      continue;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const t = await optional(join(dir, "request.json"));
    if (!t) continue;
    try {
      const projectDir = runDir(t.project),
        s = await json(join(projectDir, "state.json"));
      if (
        !Object.hasOwn(jobs, t.kind) ||
        s.botTeam?.[jobs[t.kind].owner] !== id ||
        t.bot !== id ||
        s.driver !== t.driver ||
        !/^[A-Za-z0-9-]+$/.test(t.key) ||
        sha(JSON.stringify([t.project, jobs[t.kind].owner, t.key])) !== ref
      )
        throw Error("拒绝未绑定的业务工单");
      if (
        t.kind === "approve" &&
        !(await readBot(id)).grants.includes("approve")
      )
        throw Object.assign(Error("该 Bot 没有批准 iOS 集成的权限"), {
          needsDecision: true,
        });
      if (["readUI", "readCore"].includes(t.kind)) {
        const ref = await readAuthorThread(
          projectDir,
          jobs[t.kind].owner,
          t.inputs.notification.id,
        );
        if (ref.notification.toBot !== id) throw Error("PR 通知不是发给本 Bot");
        Object.assign(t.inputs, ref);
      }
      const output = await deliver({
        ...t,
        dir: projectDir,
        botPolicy: t.policy,
        ...(t.kind.startsWith("reflect_")
          ? { validateOutput: (v) => validateReflection(v, t.inputs) }
          : {}),
      });
      await save(path, {
        output,
        pid: process.pid,
        bot: id,
        at: new Date().toISOString(),
      });
    } catch (e) {
      await save(path, {
        error: e.message,
        retryable: !!e.retryable,
        needsDecision: !!e.needsDecision,
      });
    }
    return true;
  }
  return false;
}
