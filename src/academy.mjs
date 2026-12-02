import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import {
  catalog,
  publicCatalog,
  libraryDir,
  readLesson,
  curriculum,
  primarySkill,
  optional,
} from "./library.mjs";
import { allowed, probeData } from "./staff-mcp.mjs";
import { sha, save, locked } from "./files.mjs";
import { roster } from "./roles.mjs";

const scenarios = {
  ops: "把候选版交给 CEO，列出承诺、证据和停工条件。",
  product: "为帮助老人打通视频的需求写一个可被反例推翻的验收例。",
  growth: "两次访谈是否足以证明需求？交一份最小对照分析。",
  design: "为大字号 iPhone 候选版本设计一处可核查状态，区分有图和未验证。",
  cto: "两位工程师对跨应用能力意见不同，给可验证的技术决定。",
  ios: "把一个含禁用状态的交互交给 iOS 客户端，并验证状态。",
  platform: "给本机保存失败和重开恢复各一个可核验的行为。",
  qa: "检查撤销、重开及外部跳转，区分界面反馈与达成目标。",
  release: "为只有模拟器测试的版本准备可核验的提审材料清单。",
};
const groups = {
  ops: /^(documents|presentations|figma-use-slides|template-creator|skill-installer)$/i,
  product: /ios-design-doc-writer|figma-spec|figma-use-figjam/,
  growth: /spreadsheets|excel-live-control|visualize/i,
  cto: /archify|figma-generate-diagram|openai-docs|skill-creator/,
  ios: /figma-swiftui|figma-implement-motion|figma-code-connect|figma-design-to-code|omr-cleanbuild/,
  platform: /karpathy|create-statusline|figma-generative-plugins/,
  qa: /^axe$|review-agent|officemobile-user-timeline/,
  release: /^pdf$/,
  design: /^figma-|frontend-design|imagegen/,
};
export function courses(owner, c) {
  const base = primarySkill(owner, c);
  return c.skills.filter(
    (s) =>
      s.enabled &&
      (s.id === base?.id ||
        Object.entries(groups).find(([, r]) => r.test(s.name))?.[0] === owner ||
        (owner === "ops" &&
          !Object.values(groups).some((r) => r.test(s.name)))),
  );
}
const courseKey = (s) => sha(s.id + "|" + s.hash).slice(0, 32);
const recordPath = (owner, s) =>
  join(libraryDir, "study", owner, courseKey(s) + ".json");
export async function studies(owner, c) {
  return (
    await Promise.all(
      c.skills
        .filter((s) => s.enabled)
        .map((s) => optional(recordPath(owner, s))),
    )
  ).filter(Boolean);
}
export function safeLocalModel(owner) {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(
        process.env["EVE_MODEL_URL_" + owner.toUpperCase()] ||
          process.env.EVE_MODEL_URL ||
          "http://127.0.0.1:23333",
      ).hostname,
    );
  } catch {
    return false;
  }
}
export async function train(owner, only = null, { agent, inventory } = {}) {
  if (!Object.hasOwn(roster, owner) || !safeLocalModel(owner))
    throw Error("课程学习需使用员工配置的本机模型");
  const c = inventory || (await catalog());
  if (!c.syncedAt) throw Error("请先同步本机技能目录");
  const dir = join(libraryDir, "study", owner);
  await mkdir(dir, { recursive: true });
  return locked(dir, async () => {
    const all = only
      ? c.skills.filter((s) => s.enabled && s.id === only)
      : courses(owner, c);
    if (!all.length) throw Error("没有已启用的匹配课程");
    const done = [],
      todo = [];
    for (const s of all) {
      if (await optional(recordPath(owner, s))) done.push(s.id);
      else todo.push(s);
    }
    agent ??= (await import("./drivers.mjs")).deliver;
    for (let k = 0; k < todo.length; k += 3) {
      const batch = todo.slice(k, k + 3),
        lessons = await Promise.all(
          batch.map(async (s) => {
            const page = await readLesson(s, "SKILL.md", 0, 9000);
            const clean = page.text.replace(/^---[\s\S]*?\n---\s*/, "");
            return {
              id: s.id,
              text: clean,
              hash: s.hash,
              characters: s.characters,
            };
          }),
        );
      const key =
        "study-" +
        sha(lessons.map((s) => s.id + s.hash).join("|")).slice(0, 20);
      const validateOutput = (v) => {
        if (!Array.isArray(v.work) || v.work.length !== batch.length)
          throw Error("课程作业未覆盖本批课程");
        for (const l of lessons) {
          const a = v.work.find((x) => x.id === l.id);
          if (
            !a ||
            typeof a.quote !== "string" ||
            a.quote.trim().length < 8 ||
            a.quote.length > 100 ||
            !l.text.includes(a.quote) ||
            ["when", "example", "check", "limit"].some(
              (k) =>
                typeof a[k] !== "string" || !a[k].trim() || a[k].length > 1000,
            )
          )
            throw Error("课程作业未提供对应原文或练习：" + l.id);
        }
      };
      const output = await agent({
        dir: libraryDir,
        key,
        driver: "model",
        kind: "study_" + owner,
        inputs: { scenario: scenarios[owner], lessons },
        validateOutput,
      });
      validateOutput(output);
      for (const s of batch) {
        const work = output.work.find((x) => x.id === s.id);
        await save(recordPath(owner, s), {
          id: s.id,
          owner,
          hash: s.hash,
          key,
          at: new Date().toISOString(),
          ...work,
        });
        done.push(s.id);
      }
    }
    return done;
  });
}
export async function trainTeam() {
  const owners = Object.keys(roster);
  const rows = {};
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let owner; (owner = owners.shift()); ) {
        try {
          rows[owner] = { studied: (await train(owner)).length };
        } catch (e) {
          rows[owner] = { error: e.message };
        }
      }
    }),
  );
  return rows;
}
export async function libraryContext(owner, kind, inputs) {
  const c = await catalog();
  if (!c.syncedAt || !safeLocalModel(owner)) return null;
  const studied = await studies(owner, c);
  const query = JSON.stringify([
    inputs.ceoDirection,
    inputs.question,
    inputs.feedback,
    inputs.product?.journey,
    kind,
  ]).toLowerCase();
  const base = primarySkill(owner, c);
  const prior = studied.map((s) => ({
    id: s.id,
    hash: s.hash,
    when: s.when,
    check: s.check,
  }));
  const status = await probeData();
  return {
    catalogAt: c.syncedAt,
    skills: c.skills
      .filter((s) => s.enabled)
      .map((s) => ({
        id: s.id,
        hash: s.hash,
        packageHash: s.packageHash,
        description: s.description.slice(0, 160),
      })),
    recommended: [
      ...new Set([
        ...c.skills
          .filter((s) => s.enabled && query.includes(s.name.toLowerCase()))
          .map((s) => s.id),
        ...(base ? [base.id] : []),
      ]),
    ].slice(0, 4),
    training: prior,
    mcp: c.mcp.flatMap((s) =>
      status[s.id]?.state === "connected" &&
      status[s.id].catalogAt === c.syncedAt
        ? status[s.id].tools
            .filter((t) => t.schema && allowed(owner, s.id, t.name))
            .map((t) => ({ server: s.id, name: t.name, schema: t.schema }))
        : [],
    ),
  };
}
export async function academyBoard() {
  const c = await catalog(),
    p = await probeData();
  return {
    ...publicCatalog(c),
    mcp: await Promise.all(
      c.mcp.map(async (s) => ({
        ...s,
        verified: await optional(join(libraryDir, "verified", s.id + ".json")),
        state: p[s.id]?.catalogAt === c.syncedAt ? p[s.id].state : s.state,
        discovered:
          p[s.id]?.catalogAt === c.syncedAt
            ? p[s.id].tools.map((t) => t.name)
            : [],
        callable:
          p[s.id]?.catalogAt === c.syncedAt
            ? p[s.id].tools.filter((t) => t.schema).map((t) => t.name)
            : [],
      })),
    ),
  };
}
