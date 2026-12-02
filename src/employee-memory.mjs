import { botDir } from "./bot-office.mjs";
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { root, runDir, json, save, sha } from "./files.mjs";
import { roster, jobs } from "./roles.mjs";
import { correspondence } from "./review-mail.mjs";
import { libraryContext, studies } from "./academy.mjs";
import { catalog } from "./library.mjs";

const base = join(dirname(root), "people");
const starters = JSON.parse(
  readFileSync(new URL("../company/starter-skills.json", import.meta.url)),
);
export const milestones = [
  "ready",
  "blocked",
  "product_hold",
  "signed",
  "prepared",
  "submitted",
  "listed",
];
const now = () => new Date().toISOString();
async function list(dir) {
  try {
    return (await readdir(dir)).sort();
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
export async function optional(path) {
  try {
    return await json(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
function staff(owner, bot) {
  if (bot) return join(botDir(bot), "experience");
  if (!Object.hasOwn(roster, owner)) throw Error("未知员工");
  return join(base, owner);
}
function starter(owner) {
  const [title, step, check] = starters[owner];
  return { id: "starter:" + owner, version: 1, title, steps: [step], check };
}
async function recordList(owner, bot) {
  const dir = staff(owner, bot);
  const records = await Promise.all(
    (await list(join(dir, "lessons")))
      .filter((n) => /^[a-f0-9]{32}\.json$/.test(n))
      .map((n) => json(join(dir, "lessons", n))),
  );
  const retired = new Set(records.map((r) => r.revises).filter(Boolean));
  return records
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((r) => ({ ...r, active: !retired.has(r.id) }));
}
// A Bot may serve in different playbooks. Transfer the validated method, not the work product or source excerpts.
export async function botLessons(id) {
  return (await recordList(null, id))
    .filter((r) => r.active)
    .slice(0, 6)
    .map(({ id, project, sourceKey, version, skill }) => ({
      id,
      project,
      sourceKey,
      version,
      skill,
    }));
}
export async function profile(owner) {
  const dir = join(staff(owner), "uses");
  const uses = await Promise.all(
    (await list(dir))
      .filter((n) => n.endsWith(".json"))
      .map((n) => json(join(dir, n))),
  );
  return {
    employeeId: "eve:" + owner,
    owner,
    starter: starter(owner),
    courses: await studies(owner, await catalog()),
    records: await recordList(owner),
    uses: uses.sort((a, b) => b.at.localeCompare(a.at)),
  };
}
const topics = [
  /跨应用|第三方|外部应用|外部交接|系统交接|另一款.{0,12}(软件|应用|app)|跳转|其他\s*App|微信|deep.?link/i,
  /持久化|重启|重开|重新启动|恢复原值|存档/i,
  /读屏|无障碍|放大字号|辅助功能|VoiceOver|动态字体/i,
  /提审|上架|商店审核|App Store|拒审/i,
];
function words(value) {
  const out = new Set();
  for (const token of String(value)
    .toLowerCase()
    .match(/[a-z0-9]{2,}|[\u3400-\u9fff]+/gu) || []) {
    if (/^[a-z0-9]/.test(token)) out.add(token);
    else
      for (let i = 1; i < token.length; i++) out.add(token.slice(i - 1, i + 1));
  }
  return out;
}
function searchable(v) {
  return JSON.stringify(v ?? "").toLowerCase();
}
function select(records, s, kind, inputs) {
  const query = searchable([
    s.direction,
    kind,
    inputs.feedback,
    inputs.question,
    inputs.product?.journey,
    inputs.localGoals,
    inputs.plan?.goals?.map((g) => [g.target, g.proxy, g.dependency]),
    inputs.notification?.from,
    inputs.projectAttachments?.map((a) => a.text?.slice(0, 1500)),
  ]);
  const qw = words(query);
  return records
    .filter((r) => r.active && r.project !== s.id)
    .map((r) => {
      const tags = r.skill.tags.filter((t) =>
        query.includes(t.toLowerCase()),
      ).length;
      const overlap = [...words(r.skill.when + " " + r.skill.title)].filter(
        (w) => qw.has(w),
      ).length;
      const match = topics.some(
        (t) =>
          t.test(query) &&
          t.test([r.skill.when, r.skill.title, ...r.skill.tags].join(" ")),
      );
      const relevance =
        (match ? 6 : 0) + tags * 8 + (overlap >= 2 ? Math.min(overlap, 7) : 0);
      return {
        r,
        score: relevance && relevance + (r.sourceJob === kind ? 4 : 0),
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.r.at.localeCompare(a.r.at))
    .slice(0, 3)
    .map(({ r }) => ({
      id: r.id,
      version: r.version,
      project: r.project,
      sourceKey: r.sourceKey,
      lesson: r.lesson,
      skill: r.skill,
    }));
}
export async function recall(s, owner, kind, key, inputs) {
  const snapshot = join(
    runDir(s.id),
    "experience",
    "inputs",
    owner,
    key + ".json",
  );
  const existing = await optional(snapshot);
  if (existing) return existing;
  // Keep old deliveries replayable on upgrade; new tasks in that same project can learn.
  const assigned = await optional(
    join(runDir(s.id), "employees", owner, key, "assignment.json"),
  );
  if (assigned) return assigned.inputs?.employeeContext || null;
  const context = {
    employeeId: s.botTeam?.[owner] || "eve:" + owner,
    starter: starter(owner),
    memories:
      s.driver === "model"
        ? select(await recordList(owner, s.botTeam?.[owner]), s, kind, inputs)
        : [],
  };
  if (s.driver === "model" && !["readUI", "readCore"].includes(kind)) {
    const library =
      (!s.botTeam?.[owner] ||
        (await import("./academy.mjs")).safeLocalModel(s.botTeam[owner])) &&
      (await libraryContext(owner, kind, inputs));
    if (library) context.library = library;
  }
  await save(snapshot, context);
  return context;
}
// Exact, attributable excerpts stay at the source. Future workers receive only the transferable method and its reference.
function passages(v, out = []) {
  if (typeof v === "string") {
    if (v.trim().length >= 5) out.push(v.slice(0, 600));
  } else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      if (!["swift", "art", "url", "bundleId", "quote"].includes(k))
        passages(x, out);
    }
  return out;
}
function cleanText(x, limit = 320) {
  return (
    typeof x === "string" &&
    x.trim().length > 0 &&
    x.length <= limit &&
    !/(?:https?:\/\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|\/(?:Users|home|private)\/|-----BEGIN .*KEY|\b(?:sk-|ghp_)[a-zA-Z0-9_-]{12,})/i.test(
      x,
    )
  );
}
function checkLesson(row, materials, prior, incidents) {
  const src = materials.find((m) => m.key === row.sourceKey);
  if (
    !src ||
    !row.quote?.trim() ||
    row.quote.trim().length < 5 ||
    row.quote.length > 600 ||
    !src.excerpts.some((x) => x.includes(row.quote))
  )
    throw Error("复盘必须引用对应本人工单原文");
  if (
    !cleanText(row.lesson, 480) ||
    !cleanText(row.title, 90) ||
    !cleanText(row.when) ||
    !cleanText(row.check) ||
    !Array.isArray(row.tags) ||
    row.tags.length < 1 ||
    row.tags.length > 10 ||
    row.tags.some((x) => !cleanText(x, 40)) ||
    !Array.isArray(row.steps) ||
    row.steps.length < 1 ||
    row.steps.length > 6 ||
    row.steps.some((x) => !cleanText(x))
  )
    throw Error("经验需要短小、可迁移的适用条件、步骤和验收方法");
  const prev = prior.find((x) => x.id === row.revise);
  if (
    row.relation === "repeated"
      ? !row.failureQuote ||
        row.failureQuote.trim().length < 5 ||
        row.failureQuote.length > 320 ||
        !incidents.some((i) => i.text.includes(row.failureQuote))
      : row.failureQuote !== ""
  )
    throw Error("认定问题复发必须逐字引用这次的退回或失败证据");
  if (
    row.relation === "new"
      ? row.revise !== "" || row.revisionReason !== ""
      : !["refined", "repeated"].includes(row.relation) ||
        !prev ||
        !cleanText(row.revisionReason) ||
        (prev.skill.check === row.check &&
          JSON.stringify(prev.skill.steps) === JSON.stringify(row.steps))
  )
    throw Error("复发和修订必须指向本人在本项目参考过的经验，并给出改进的方法");
  return src;
}
export async function rememberUse(s, owner, key, items, at) {
  if (s.driver !== "model" || !items?.length) return;
  await save(
    join(
      staff(owner, s.botTeam?.[owner]),
      "uses",
      sha(s.id + "|" + key).slice(0, 32) + ".json",
    ),
    { project: s.id, key, at, items },
  );
}
export async function reflectProject(s, agent) {
  if (s.driver !== "model" || !milestones.includes(s.phase))
    throw Error("只可从已交付或明确停工的真实模型项目复盘");
  const dir = runDir(s.id);
  const phase = s.phase;
  const people = {};
  const path = join(dir, "experience", "review.json");
  if (s.autoDispatch)
    await save(path, {
      phase,
      round: s.attempt,
      at: now(),
      people: {},
      complete: false,
      interrupted: true,
    });
  const feedback = (await correspondence(dir)).filter(
    (n) => n.verdict === "rework",
  );
  await Promise.all(
    Object.keys(roster).map(async (owner) => {
      try {
        const folder = join(dir, "employees", owner);
        const materials = [];
        const refs = new Map();
        for (const key of await list(folder)) {
          if (key.startsWith("reflect-")) continue;
          const d = await optional(join(folder, key, "delivery.json"));
          if (
            !d ||
            d.employee !== owner ||
            (d.botId || null) !== (s.botTeam?.[owner] || null) ||
            jobs[d.job]?.owner !== owner ||
            d.model === "fixed-fixture"
          )
            continue;
          const excerpts = passages(d.output).slice(0, 12);
          if (!excerpts.length) continue;
          materials.push({
            key,
            kind: d.job,
            hash: sha(JSON.stringify(d.output)),
            at: d.finishedAt,
            excerpts,
          });
          if (d.experienceUse?.length) {
            const snapshot = await optional(
              join(dir, "experience", "inputs", owner, key + ".json"),
            );
            for (const m of snapshot?.memories || []) {
              const receipt = d.experienceUse.find((u) => u.id === m.id);
              if (receipt)
                refs.set(m.id, {
                  ...m,
                  lastUse: {
                    key,
                    status: receipt.status,
                    reason: receipt.reason,
                  },
                });
            }
          }
        }
        if (!materials.length) {
          people[owner] = { status: "no_work" };
          return;
        }
        materials.sort(
          (a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key),
        );
        const selected = materials.slice(0, 8);
        const prior = [...refs.values()];
        const incidents = [
          ...(s.reason
            ? [{ source: "项目停工原因", text: s.reason.slice(0, 2400) }]
            : []),
          ...(s.evidence?.passed === false && s.evidence.reason
            ? [{ source: "模拟器失败", text: s.evidence.reason.slice(0, 1800) }]
            : []),
          ...feedback
            .filter((n) => n.from === owner || n.to === owner)
            .slice(-6)
            .map((n) => ({
              source: n.id,
              text: [n.assessment, ...n.findings].join("；").slice(0, 1200),
            })),
        ];
        const rev = sha(
          JSON.stringify([
            phase,
            s.fitIntake?.revision,
            s.attempt,
            selected.map((m) => [m.key, m.hash]),
          ]),
        ).slice(0, 16);
        const key = "reflect-" + rev;
        const local = join(dir, "experience", owner, key + ".json");
        const old = await optional(local);
        if (old) {
          people[owner] = old;
          return;
        }
        const inputs = {
          milestone: phase,
          boardDecisions: s.decisions,
          materials: selected,
          incidents,
          prior,
          result: {
            round: s.attempt,
            tested: s.evidence?.passed ?? null,
            qa: s.qa?.verdict ?? null,
            integrated: !!s.digest,
          },
          limits:
            "每人至多一条；lesson ≤480 字，title ≤90 字，when/check/每步 ≤320 字，1–6 步，1–10 个短检索词。只归纳自己的方法。",
        };
        const validateOutput = (v) => validateReflection(v, inputs);
        const out = await agent({
          driver: s.driver,
          dir,
          key,
          kind: "reflect_" + owner,
          inputs,
          validateOutput,
        });
        validateOutput(out);
        let id = null;
        for (const row of out.lessons) {
          const src = checkLesson(row, selected, prior, incidents);
          id = sha([owner, s.id, rev].join("|")).slice(0, 32);
          const prev = prior.find((m) => m.id === row.revise);
          const file = join(
            staff(owner, s.botTeam?.[owner]),
            "lessons",
            id + ".json",
          );
          if (!(await optional(file)))
            await save(file, {
              id,
              owner,
              project: s.id,
              phase,
              sourceKey: src.key,
              sourceJob: src.kind,
              sourceHash: src.hash,
              quote: row.quote,
              lesson: row.lesson,
              at: now(),
              relation: row.relation,
              version: (prev?.version || 0) + 1,
              revises: prev?.id || null,
              revisionReason: prev ? row.revisionReason : "",
              ...(row.relation === "repeated"
                ? {
                    failure: {
                      source: incidents.find((i) =>
                        i.text.includes(row.failureQuote),
                      ).source,
                      quote: row.failureQuote,
                    },
                  }
                : {}),
              skill: {
                title: row.title,
                when: row.when,
                tags: row.tags,
                steps: row.steps,
                check: row.check,
              },
            });
        }
        const result = { status: id ? "learned" : "no_lesson", key, id };
        await save(local, result);
        people[owner] = result;
      } catch (e) {
        people[owner] = {
          status: "retry",
          error: e.message,
          retryable: e.retryable === true,
        };
      }
    }),
  );
  const report = {
    phase,
    round: s.attempt,
    at: now(),
    people,
    complete: !Object.values(people).some((p) => p.status === "retry"),
  };
  await save(path, report);
  return report;
}

export function validateReflection(v, { materials, prior, incidents }) {
  if (!Array.isArray(v.lessons) || v.lessons.length > 1)
    throw Error("复盘格式错误");
  for (const row of v.lessons) checkLesson(row, materials, prior, incidents);
}
