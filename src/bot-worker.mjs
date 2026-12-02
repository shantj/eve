import { roomStep, roomDirections } from "./project-room.mjs";
import { hostContext, hostFrame, assertHostReceipt } from "./repository.mjs";
import { mkdir } from "node:fs/promises";
import { watch } from "node:fs";
import { join } from "node:path";
import { json, locked } from "./files.mjs";
import { botLessons } from "./employee-memory.mjs";
import { model } from "./drivers.mjs";
import {
  botDir,
  missionDir,
  missionHost,
  readBot,
  listBots,
  readMission,
  missions,
  changeMission,
  candidateText,
} from "./bot-office.mjs";
import {
  applyTurn,
  recoverHostQA,
  turnGuide,
  turnSchema,
} from "./bot-turn.mjs";
export async function botMemory(bot, skip) {
  const memories = [];
  for (const id of await missions()) {
    if (id === skip) continue;
    const s = await readMission(id);
    if (!s.members.includes(bot)) continue;
    const acted = s.history.filter((x) => x.from === bot);
    if (!acted.length) continue;
    const corrected =
      (s.history.some((x) => x.type === "return" && x.from !== bot) ||
        s.versions?.some((v) => v.verification?.passed === false)) &&
      acted.some((x) => x.type === "propose") &&
      s.result;
    const failed = (s.versions || []).flatMap(
      (v) => v.verification?.checks.filter((c) => !c.passed) || [],
    );
    const extra = failed.some(
      (c) =>
        c.actual &&
        c.expected &&
        typeof c.actual === "object" &&
        typeof c.expected === "object" &&
        Object.keys(c.actual).some((k) => !Object.hasOwn(c.expected, k)),
    );
    const observed =
      s.needsHostWalks &&
      s.result?.source === s.verification?.source &&
      s.hostWalks?.product?.passed &&
      s.hostWalks?.design?.passed &&
      s.result;
    let hostMethod;
    if (observed) {
      const count = s.verification.checks.length,
        changed = s.verification.baseline.filter((t) => !t.passed).length;
      if (bot === s.verification.by)
        hostMethod =
          "独立 QA：从原 App 正常启动编写 " +
          count +
          " 条界面旅程，同一套断言在原版有 " +
          changed +
          " 条失败、在改后版全部通过。下一次先验证用例能区分旧行为。";
      else if (bot === s.walkers?.product || bot === s.walkers?.design) {
        const role = bot === s.walkers.product ? "product" : "design",
          v = s.hostWalks[role];
        hostMethod =
          (role === "product"
            ? "产品走查：逐项对照功能结果和返回路径。"
            : "设计走查：用界面变化前后的画面检查控件、信息层级和可见范围。") +
          "上次签收了 " +
          v.observations.length +
          " 条有截图出处的观察；缺实测时不能代签。";
      } else if (bot === s.writer)
        hostMethod =
          "工程实现：只在原分支的登记文件上提交精确改动；以原 App 的可见结果和两位走查人的回执作为交付条件。";
      else if (bot === s.review.by)
        hostMethod =
          "同行评审：在独立 QA 启动前核对原文件和候选差异，重用原入口验收；改版后不能沿用旧回执。";
      else if (bot === s.lead)
        hostMethod =
          "项目负责人：选同版验收、产品走查和设计走查都齐备的候选；模拟器交付不能算真实上架。";
    }
    memories.push({
      project: id,
      at: s.result?.at || acted.at(-1).at,
      format: s.format,
      actions: [...new Set(acted.map((x) => x.type))],
      outcome: s.phase,
      ...(hostMethod
        ? {
            learnedFrom: {
              source: s.result.source,
              roleEvents: acted.map((x) => x.type),
              criteria: s.criteria.map((x) => x.id),
            },
          }
        : {}),
      method:
        extra &&
        s.result &&
        [s.writer, s.candidate?.reviewer, s.verification?.by].includes(bot)
          ? "此前一版在独立执行中返回了预期之外的字段。按允许的字段逐个构造输出，并用夹带额外字段的输入对整个输出做相等断言。"
          : corrected
            ? "已有同岗经历：第一次送审不代表通过。修复评审指出的反例并重新提交，旧版签核不能沿用。"
            : hostMethod,
    });
  }
  return memories.sort((a, b) => a.at.localeCompare(b.at)).slice(-8);
}
export async function botStep(bot, ask = model, signal, intake) {
  const profile = await readBot(bot);
  if (!profile.enabled) return false;
  for (const id of await missions()) {
    const s = await readMission(id);
    if (
      s.lead === bot &&
      s.staffing?.assigned &&
      ["ios", "working"].includes(s.phase)
    )
      await intake?.team?.(s);
    if (s.phase === "ios" && s.lead === bot) await intake?.accept(s);
    if (s.phase !== "working" || !s.members.includes(bot)) continue;
    const row = s.mail.find(
      (m) => m.to === bot && m.status === "queued" && !(m.after > Date.now()),
    );
    if (!row) continue;
    const claimed = await changeMission(id, async (x) => {
      const m = x.mail.find((t) => t.id === row.id);
      if (x.phase !== "working" || m?.status !== "queued") return false;
      if (m.tries >= 3) {
        x.phase = "ceo";
        x.question =
          "Bot " + bot + " 的任务连续中断，需要检查模型或补充方向后继续。";
        x.held = m.id;
        return false;
      }
      m.projectDirection ??= await roomDirections(id);
      row.projectDirection = m.projectDirection;
      m.tries++;
      m.lastStarted = new Date().toISOString();
      m.worker = process.pid;
      return true;
    });
    if (!claimed) continue;
    try {
      const saved = await recoverHostQA(s, row);
      if (saved) {
        await applyTurn(id, profile, row, saved.output, {
          model: saved.model,
          effort: saved.effort,
          pid: process.pid,
          recovered: true,
        });
        return true;
      }
      const roster = await Promise.all(s.members.map(readBot));
      const inputs = {
        self: profile,
        ...(row.kind === "staff"
          ? {
              availableColleagues: (await listBots())
                .filter((p) => p.enabled && p.id !== bot)
                .map(({ id, name, skills, grants }) => ({
                  id,
                  name,
                  skills,
                  grants,
                })),
            }
          : {}),
        goal: s.goal,
        ...(s.attachments?.length
          ? {
              projectAttachments: await json(
                join(missionDir(id), "attachments", "context.json"),
              ),
            }
          : {}),
        boardDecisions: s.decisions || [],
        ...(row.projectDirection?.length
          ? { projectDirection: row.projectDirection }
          : {}),
        projectPurpose: s.purpose,
        ...(s.briefs ? { briefs: s.briefs } : {}),
        learnedMethods: await botLessons(bot),
        format: s.format,
        ...(s.repository ? { host: hostContext(await missionHost(s)) } : {}),
        lead: s.lead,
        writer: s.writer,
        team: roster.map(({ id, name, skills, grants }) => ({
          id,
          name,
          skills,
          grants,
        })),
        message: row,
        criteria: s.criteria,
        feedback: row.error || "",
        candidate: s.candidate
          ? { ...s.candidate, content: await candidateText(s) }
          : null,
        review: s.review,
        verification: s.verification,
        history: s.history.slice(-14),
        personalMemory: await botMemory(bot, id),
      };
      let images = [];
      if (["product-walk", "design-walk"].includes(row.kind)) {
        const h = await missionHost(s),
          content = await candidateText(s);
        await assertHostReceipt(s, h, content);
        const unique = new Map();
        for (const t of s.verification.checks)
          for (const f of t.frames) {
            const label = t.criterion + " · " + f.file;
            if (unique.has(f.hash)) {
              unique.get(f.hash).id += "、" + label;
              continue;
            }
            unique.set(f.hash, {
              id: label,
              url:
                "data:image/png;base64," +
                (await hostFrame(s, h, content, f)).toString("base64"),
            });
          }
        images = [...unique.values()];
      }
      const r = await ask(
        {
          employeeId: bot,
          botPolicy: profile,
          signal,
          job: "bot_turn",
          schema: turnSchema,
          instructions:
            turnGuide +
            (inputs.projectDirection
              ? " 本项目的已采纳讨论在 projectDirection。按职责在本次工作中落实；与冻结标准或权限冲突时说明影响并向 CEO 升级，不得忽略或擅改验收。"
              : ""),
          inputs,
        },
        images,
      );
      if (signal?.aborted || !(await readBot(bot)).enabled) return false;
      await applyTurn(id, profile, row, r.output, {
        model: r.model,
        effort: r.effort || "provider",
        pid: process.pid,
      });
    } catch (e) {
      if (signal?.aborted) return false;
      await changeMission(id, (x) => {
        const m = x.mail.find((t) => t.id === row.id);
        if (m?.status !== "queued" || x.phase !== "working") return;
        m.error = String(e.message).slice(0, 1600);
        m.after = Date.now() + (e.retryable ? 3000 : 100) * 2 ** (m.tries - 1);
        if (m.tries >= 3) {
          x.held = m.id;
          x.phase = "ceo";
          x.question = profile.name + " 无法完成这次交接：" + m.error;
        }
      });
    }
    return true;
  }
  return false;
}
export async function serveBot(id, { signal, otherStep, intake } = {}) {
  await readBot(id);
  const dir = join(botDir(id), "worker");
  await mkdir(dir, { recursive: true });
  return locked(dir, async () => {
    let notify,
      dirty = false;
    const wake = () => {
      dirty = true;
      notify?.();
    };
    const watcher = watch(botDir(id), wake);
    signal?.addEventListener("abort", wake);
    let conversationFirst = true;
    try {
      while (!signal?.aborted && (await readBot(id)).enabled) {
        dirty = false;
        if (conversationFirst && (await roomStep("bot:" + id, model, signal))) {
          conversationFirst = false;
          continue;
        }
        conversationFirst = true;
        if (
          (await otherStep?.(id)) ||
          (await botStep(id, model, signal, intake))
        )
          continue;
        if (!dirty && !signal?.aborted)
          await new Promise((r) => {
            const t = setTimeout(r, 2000);
            notify = () => {
              clearTimeout(t);
              r();
            };
          });
        notify = null;
      }
    } finally {
      watcher.close();
      signal?.removeEventListener("abort", wake);
    }
  });
}
