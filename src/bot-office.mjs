import {
  bindRepository,
  assertHostReceipt,
  requireHostWalks,
} from "./repository.mjs";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { prepareAttachments, storeAttachments } from "./attachments.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { root, json, save, locked, lockState, sha } from "./files.mjs";
import { decisionsSnapshot } from "./board.mjs";
import { checkedEffort, modelPolicy } from "./model-policy.mjs";
export const office = join(root, ".bot-company");
export const idOK = (v) =>
  typeof v === "string" &&
  /^[a-z][a-z0-9-]{0,47}$/.test(v) &&
  !Object.hasOwn(Object.prototype, v);
function identifier(id) {
  if (!idOK(id)) throw Error("无效的 Bot 或项目编号");
  return id;
}
export const botDir = (id) => join(office, "bots", identifier(id));
export const missionDir = (id) => join(office, "missions", identifier(id));
export const readBot = (id) => json(join(botDir(id), "profile.json"));
export const readMission = (id) => json(join(missionDir(id), "state.json"));
export async function entries(dir) {
  try {
    return await readdir(dir);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
export const textField = (v, n, label) => {
  if (typeof v !== "string" || !v.trim() || v.length > n)
    throw Error("无效字段：" + label);
  return v.trim();
};
export const permissions = [
  "lead",
  "write",
  "review",
  "verify",
  "approve",
  "product-walk",
  "design-walk",
];
const walkStaff = [
  {
    id: "product-reviewer",
    name: "产品经理",
    skills: "按原目标和反例走查真实用户路径，验证核心结果。",
    grants: ["product-walk"],
  },
  {
    id: "design-reviewer",
    name: "设计师",
    skills: "查看原 App 的实测画面，检查信息层级、可读性、控件与隐私状态。",
    grants: ["design-walk"],
  },
];
export function hostWalkers(profiles, lead) {
  for (const p of profiles.filter(
    (b) => b.id !== lead && b.grants.includes("product-walk"),
  ))
    for (const d of profiles.filter(
      (b) => b.id !== p.id && b.id !== lead && b.grants.includes("design-walk"),
    )) {
      try {
        requireTeam(
          profiles.filter((b) => b !== p && b !== d && b.id !== lead),
          lead,
        );
        return { product: p.id, design: d.id };
      } catch {}
    }
  throw Error("界面交付需要独立的 PM、设计师、作者、同行评审和 QA");
}
export const templates = [
  {
    id: "lead",
    name: "负责人",
    skills: "梳理用户结果与反例，组织团队，核对证据后交付。",
    grants: ["lead"],
  },
  {
    id: "engineer-a",
    name: "工程师 A",
    skills: "实现可验证的候选作品；有疑问先找同事，收到退回后修改原作品。",
    grants: ["write", "review"],
  },
  {
    id: "engineer-b",
    name: "工程师 B",
    skills: "工程实现与独立评审，核对边界和会泄露私人字段的反例。",
    grants: ["write", "review"],
  },
  {
    id: "qa",
    name: "独立 QA",
    skills: "编写输入和预期输出，复现失败；不采用作者的自测声明。",
    grants: ["verify"],
  },
];
export async function registerBot(v) {
  const id = identifier(v.id);
  const grants = [...new Set(v.grants || [])];
  if (!grants.every((x) => permissions.includes(x)))
    throw Error("能力不受支持");
  const p = {
    id,
    name: textField(v.name, 80, "名字"),
    skills: textField(v.skills, 1600, "技能"),
    grants,
    model: v.model ? textField(v.model, 120, "模型") : "",
    effort: v.effort ? checkedEffort(v.effort) : "",
    enabled: true,
    createdAt: new Date().toISOString(),
  };
  await mkdir(join(office, "bots"), { recursive: true });
  await mkdir(botDir(id));
  await save(join(botDir(id), "profile.json"), p);
  return p;
}
export async function seedTeam() {
  for (const p of templates) {
    try {
      await registerBot(p);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
}
export async function mutate(dir, fn) {
  for (let n = 0; ; n++) {
    try {
      return await locked(dir, fn);
    } catch (e) {
      if (
        n >= 100 ||
        (!e.message.startsWith("项目已锁定") &&
          !e.message.startsWith("项目锁已更新") &&
          e.code !== "EEXIST")
      )
        throw e;
      await delay(15 + (n % 13));
    }
  }
}
export async function setBot(id, change) {
  const dir = botDir(id);
  return mutate(dir, async () => {
    const p = await readBot(id);
    for (const k of ["enabled", "standby", "model", "effort", "skills"])
      if (Object.hasOwn(change, k)) {
        const v = change[k];
        if (["enabled", "standby"].includes(k) && typeof v !== "boolean")
          throw Error("需要布尔值");
        p[k] = ["enabled", "standby"].includes(k)
          ? v
          : k === "effort"
            ? v
              ? checkedEffort(v)
              : ""
            : k === "model"
              ? v
                ? textField(v, 120, k)
                : ""
              : textField(v, 1600, k);
      }
    await save(join(dir, "profile.json"), p);
    return p;
  });
}
export async function listBots() {
  const bots = await Promise.all(
    (await entries(join(office, "bots"))).filter(idOK).map(async (id) => {
      try {
        const p = await readBot(id),
          lock = await lockState(join(botDir(id), "worker"));
        return {
          ...p,
          effectiveModel: p.model || modelPolicy(id).model,
          effectiveEffort: p.effort || modelPolicy(id).effort,
          online: !!(lock?.pid && !lock.dead),
          pid: lock && !lock.dead ? lock.pid : null,
        };
      } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
    }),
  );
  return bots.filter(Boolean);
}
export function mail(
  s,
  from,
  to,
  kind,
  text,
  source = s.candidate?.source || null,
) {
  if (!s.members.includes(to)) throw Error("收件人不在团队中：" + to);
  const m = {
    id: ++s.seq,
    createdAt: new Date().toISOString(),
    from,
    to,
    kind,
    text,
    source,
    status: "queued",
    tries: 0,
  };
  s.mail.push(m);
  return m;
}
export async function wakeBot(id) {
  await writeFile(join(botDir(id), "wake"), String(Date.now()));
}
export function requireTeam(profiles, lead) {
  if (
    !profiles.some(
      (w) =>
        w.id !== lead &&
        w.grants.includes("write") &&
        profiles.some(
          (r) =>
            r.id !== w.id &&
            r.grants.includes("review") &&
            profiles.some(
              (q) =>
                q.id !== w.id && q.id !== r.id && q.grants.includes("verify"),
            ),
        ),
    )
  )
    throw Error("需要能彼此独立的作者、评审人和 QA");
}
export async function createMission({
  goal,
  lead,
  members,
  format = "auto",
  purpose = "product",
  repository,
  files = [],
}) {
  const prepared = await prepareAttachments(files);
  goal = textField(
    goal ||
      (prepared.length
        ? "按附件立项：" + prepared.map((x) => x.meta.name).join("、")
        : ""),
    4000,
    "目标",
  );
  if (!["trial", "product"].includes(purpose)) throw Error("无效用途");
  const host = repository ? await bindRepository(repository) : null;
  if (host) {
    if (!["auto", "repository"].includes(format))
      throw Error("已绑定原仓库，不能替换交付方式");
    format = "repository";
  }
  if (
    ![
      "auto",
      "module",
      "document",
      "draft",
      ...(host ? ["repository"] : []),
    ].includes(format)
  )
    throw Error("未知交付类型");
  const automatic = members === undefined;
  const needsWalks = host?.p.checks.some((c) => c.kind === "ios-ui");
  if (automatic || !lead) {
    let roster = await listBots();
    if (!roster.length && automatic && !lead) {
      await seedTeam();
      roster = await listBots();
    }
    lead ||= roster
      .filter((b) => b.enabled && b.grants.includes("lead"))
      .sort(
        (a, b) =>
          Number(b.id === "lead") - Number(a.id === "lead") ||
          a.id.localeCompare(b.id),
      )[0]?.id;
    if (!lead) throw Error("公司需要一名已启用且有立项权限的负责人");
    if (automatic && needsWalks)
      for (const p of walkStaff) {
        if (!roster.some((b) => b.grants.includes(p.grants[0])))
          try {
            await registerBot(p);
          } catch (e) {
            if (e.code !== "EEXIST") throw e;
          }
      }
  }
  if (automatic) members = [];
  if (!Array.isArray(members) || members.length > 20)
    throw Error("团队成员无效");
  members = format === "draft" ? [lead] : [...new Set([lead, ...members])];
  const profiles = await Promise.all(members.map(readBot));
  if (profiles.some((p) => !p.enabled))
    throw Error("团队包含已停用的 Bot，请启动或换人");
  if (!profiles[0].grants.includes("lead")) throw Error("负责人需要 lead 权限");
  if (!automatic && ["module", "document", "repository"].includes(format))
    requireTeam(profiles, lead);
  const id = "g-" + randomUUID();
  const s = {
    id,
    goal,
    lead,
    members,
    purpose,
    format,
    ...(needsWalks
      ? {
          needsHostWalks: true,
          briefRequired: true,
          ...(!automatic ? { walkers: hostWalkers(profiles, lead) } : {}),
        }
      : {}),
    ...(host
      ? {
          repository: {
            id: host.p.id,
            dir: host.p.dir,
            branch: host.p.branch,
            head: host.head,
            snapshot: sha(JSON.stringify(host)),
          },
        }
      : {}),
    ...(prepared.length
      ? {
          attachments: prepared.map((x) => ({ ...x.meta, hash: sha(x.bytes) })),
        }
      : {}),
    decisions: await decisionsSnapshot(),
    created: new Date().toISOString(),
    phase: "working",
    ...(automatic && format !== "draft"
      ? { staffing: { mode: "automatic", assigned: false } }
      : {}),
    seq: 0,
    turns: 0,
    limit: 48,
    criteria: [],
    history: [],
    mail: [],
  };
  mail(s, "CEO", lead, s.staffing ? "staff" : "goal", goal);
  const parent = join(office, "missions");
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".new-"));
  try {
    await storeAttachments(staging, prepared);
    if (host) await save(join(staging, "repository.json"), host);
    await save(join(staging, "state.json"), s);
    await rename(staging, missionDir(id));
  } catch (e) {
    await rm(staging, { recursive: true, force: true });
    throw e;
  }
  await wakeBot(lead);
  return s;
}
export async function missions() {
  return (await entries(join(office, "missions"))).filter(idOK);
}
export async function changeMission(id, fn) {
  const dir = missionDir(id);
  return mutate(dir, async () => {
    const s = await readMission(id);
    const seq = s.seq,
      prior = s.phase;
    const r = await fn(s);
    await save(join(dir, "state.json"), s);
    await Promise.all(
      [
        ...new Set(
          s.mail
            .filter(
              (m) => m.status === "queued" && (m.id > seq || prior !== s.phase),
            )
            .map((m) => m.to),
        ),
      ].map(wakeBot),
    );
    return r;
  });
}
export const answerTicket = (s) =>
  sha(JSON.stringify([s.id, s.phase, s.held, s.question, s.seq, s.turns]));
export async function answerMission(id, answer, expectedTicket) {
  return changeMission(id, (s) => {
    if (s.phase !== "ceo") throw Error("项目没有待答问题");
    if (expectedTicket !== undefined && answerTicket(s) !== expectedTicket)
      throw Object.assign(Error("待答问题已经改变，请刷新"), { status: 409 });
    const reply = textField(answer, 4000, "CEO 答复");
    s.history.push({
      from: "CEO",
      type: "answer",
      text: reply,
      at: new Date().toISOString(),
    });
    s.phase = "working";
    s.limit = s.turns + 48;
    const held =
      s.mail.find((m) => m.id === s.held) ||
      s.mail.find((m) => m.status === "queued");
    if (!held) throw Error("找不到待恢复的工单");
    held.status = held.status === "queued" ? "superseded" : held.status;
    const next = mail(
      s,
      "CEO",
      held.to,
      held.kind,
      held.text + "\nCEO 答复：" + reply,
      held.source,
    );
    next.resumes = held.id;
    delete s.held;
    delete s.question;
    return s;
  });
}
export const candidatePath = (id, hash) => {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("候选摘要错误");
  return join(missionDir(id), "artifacts", hash);
};
export async function candidateText(s, source = s.candidate?.source) {
  const data = await readFile(candidatePath(s.id, source));
  if (sha(data) !== source) throw Error("候选文件与摘要不一致");
  return data.toString("utf8");
}
export async function missionHost(s) {
  const h = await json(join(missionDir(s.id), "repository.json"));
  if (s.repository?.snapshot !== sha(JSON.stringify(h)))
    throw Error("宿主档案与立项时不符");
  return h;
}
export async function resultValid(s) {
  if (!s.result) return null;
  try {
    const body = await candidateText(s, s.result.source);
    if (s.format === "repository") {
      if (
        s.verification?.engine !== "host-checkout" ||
        s.verification?.head !== s.repository?.head
      )
        return false;
      await assertHostReceipt(s, await missionHost(s), body);
      requireHostWalks(s);
    }
    return (
      s.phase === "drafted" ||
      (s.phase === "delivered" &&
        s.review?.source === s.result.source &&
        s.verification?.source === s.result.source &&
        s.verification?.passed === true)
    );
  } catch {
    return false;
  }
}
export async function listMissions() {
  return Promise.all(
    (await missions()).map(async (id) => {
      const s = await readMission(id);
      return {
        id,
        goal: s.goal,
        phase: s.phase,
        lead: s.lead,
        created: s.created,
        format: s.format,
        nativeProject: s.nativeProject,
        resultValid: await resultValid(s),
      };
    }),
  );
}

export async function attachmentBytes(s, id) {
  const a = s.attachments?.find((f) => f.id === id);
  if (!a || !/^[-a-f0-9]{36}$/.test(id)) throw Error("找不到项目附件");
  const bytes = await readFile(join(missionDir(s.id), "attachments", id));
  if (sha(bytes) !== a.hash) throw Error("附件内容与立项时不同");
  return bytes;
}
