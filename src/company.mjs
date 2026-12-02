import { taskRoomDirections } from "./task-directions.mjs";
import { bindings, routeNative } from "./bot-native.mjs";
import { botService } from "./bot-service.mjs";
import { handoffs } from "./goal-loop.mjs";
import { mkdir, readFile, rm, mkdtemp, rename } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { root, runDir, json, locked, save, sha } from "./files.mjs";
import { jobs, validate } from "./roles.mjs";
import { deliver } from "./drivers.mjs";
import { inspect, makeSource, validIdentity } from "./ios.mjs";
import { openPulls, integrate, gate } from "./pulls.mjs";
import { postReview, correspondence } from "./review-mail.mjs";
import { assetNames, renderArt } from "./art.mjs";
import { prepareAttachments, storeAttachments } from "./attachments.mjs";
import { fitResult } from "./product-fit.mjs";
import { readDeviceGate } from "./device-gate.mjs";
import { collectJourney } from "./ios-journey.mjs";
import {
  walkPacket,
  verifyWalkFiles,
  verifiedJourney,
} from "./walkthrough.mjs";
import { recall, reflectProject, milestones } from "./employee-memory.mjs";
export const readRun = (id) => json(join(runDir(id), "state.json"));
export const writeRun = (s) => save(join(runDir(s.id), "state.json"), s);
import { board, decisionsSnapshot } from "./board.mjs";
export async function memo(text) {
  if (!text?.trim()) throw Error("决定不能为空");
  const item = { date: new Date().toISOString(), from: "CEO", text };
  await save(join(board, Date.now() + "-" + randomUUID() + ".json"), item);
  return item;
}
export async function create(
  direction,
  driver = "model",
  identity = {},
  files = [],
  deviceRequirement = "",
  {
    purpose = driver === "demo" ? "trial" : "product",
    evidence = "",
    marketEvidence = "",
    autoDispatch = false,
    botTeam = null,
    originMission = null,
    surface = "new-ios",
  } = {},
) {
  if (
    !["new-ios", "existing-ios"].includes(surface) ||
    !["trial", "product"].includes(purpose) ||
    typeof evidence !== "string" ||
    evidence.length > 12000 ||
    typeof marketEvidence !== "string" ||
    marketEvidence.length > 12000
  )
    throw Error("无效项目用途或实测材料");
  const team = await bindings(botTeam);
  const prepared = await prepareAttachments(files);
  if (!direction.trim() && prepared.length)
    direction =
      "按项目附件立项：" + prepared.map((f) => f.meta.name).join("、");
  if (!direction.trim() || !["model", "demo"].includes(driver))
    throw Error("缺少 CEO 方向或未知执行方式");
  if (originMission && !/^g-[a-f0-9-]{36}$/.test(originMission))
    throw Error("无效来源目标");
  const id = originMission
    ? "app-" + originMission.slice(2)
    : new Date().toISOString().slice(0, 10) + "-" + randomUUID().slice(0, 8);
  identity = {
    bundleId: "com.example.eve.p" + id.replaceAll("-", ""),
    version: "1.0",
    buildNumber: "1",
    ...identity,
  };
  validIdentity(identity);
  const decisions = originMission
    ? (await (await import("./bot-office.mjs")).readMission(originMission))
        .decisions || []
    : await decisionsSnapshot();
  await mkdir(root, { recursive: true });
  if (originMission) {
    try {
      const prior = await readRun(id);
      if (
        prior.originMission !== originMission ||
        prior.direction !== direction
      )
        throw Error("来源目标不符");
      return prior;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  const buildDir = originMission
    ? await mkdtemp(join(root, ".intake-"))
    : runDir(id);
  if (!originMission) await mkdir(buildDir);
  const s = {
    id,
    direction,
    ...(originMission ? { originMission } : {}),
    ...(Object.keys(team).length ? { botTeam: team } : {}),
    driver,
    purpose,
    surface,
    ...(autoDispatch === true ? { autoDispatch: true } : {}),
    ...(evidence.trim() || marketEvidence.trim()
      ? {
          fitIntake: {
            revision: 1,
            feedback: "",
            evidence: evidence.trim(),
            marketEvidence: marketEvidence.trim(),
          },
        }
      : {}),
    identity,
    decisions,
    ...(prepared.length ? { attachments: prepared.map((f) => f.meta) } : {}),
    phase: "charter",
    fitVersion: 1,
    collaborationVersion: 1,
    visualPolicyVersion: 1,
    employeeVersion: 1,
    attempt: 1,
    history: [],
  };
  try {
    await storeAttachments(buildDir, prepared);
    if (deviceRequirement && driver === "model")
      await save(join(buildDir, "release", "device-gate.json"), {
        requirement: deviceRequirement,
      });
    await save(join(buildDir, "state.json"), s);
    if (originMission) await rename(buildDir, runDir(id));
  } catch (e) {
    await rm(buildDir, { recursive: true, force: true });
    throw e;
  }
  return s;
}
function move(s, next, note = "") {
  s.history.push({
    at: new Date().toISOString(),
    from: s.phase,
    next,
    attempt: s.attempt,
    note,
  });
  s.phase = next;
}
function block(s, reason) {
  s.reason = reason;
  move(s, "blocked", reason);
}
function repair(s, feedback, next = "build") {
  s.feedback = feedback;
  if (s.attempt - (s.roundStart || 1) >= 2)
    block(s, "三轮仍未解阻，请 CEO 重新定范围：" + feedback);
  else {
    move(s, next, feedback);
    s.attempt++;
    delete s.extraQA;
    delete s.observationRequest;
  }
}
export const evidenceDir = (s) =>
  join(runDir(s.id), "evidence", "v" + s.attempt);
export async function reviewedSource(s) {
  if (!s.digest) throw Error("无已批准源码");
  const b = await readFile(join(runDir(s.id), "release", "source.zip"));
  if (sha(b) !== s.digest || s.digest !== s.evidence.sourceHash)
    throw Error("受测源码摘要不匹配");
  if (s.collaborationVersion) {
    gate(s.pull.prs, s.reviews, s.qa, s.approval);
    await verifyWalkFiles(runDir(s.id), s);
  }
  return b;
}
const facts = (s) => ({
  direction: s.direction,
  charter: s.charter,
  product: s.spec,
  research: s.research,
  design: s.design,
  architecture: s.arch,
  acceptance: s.acceptance,
  ...(s.fit ? { outcomeContract: s.fit.goals } : {}),
  ...(s.discussions?.length ? { implementationDecisions: s.discussions } : {}),
});
const localGoals = (s) =>
  (s.fit?.goals || []).filter(
    (g) => !s.fit.external.some((e) => e.id === g.id),
  );
export function report(s) {
  return [
    "# " + s.spec.title,
    "",
    "CEO：" + s.direction,
    "",
    "执行方式：" +
      s.driver +
      "；版本：" +
      s.identity.version +
      " (" +
      s.identity.buildNumber +
      ")；工程已签核，尚未提交 Apple。",
    "",
    s.listing.summary,
    "",
    ...s.history
      .filter((h) => h.from === "consult")
      .flatMap((h) => [
        "技术讨论：[同事建议与问题](../employees/cto/decision-v" +
          h.attempt +
          "/assignment.json) → [CTO 决定](../employees/cto/decision-v" +
          h.attempt +
          "/delivery.json)。",
        "",
      ]),
    "## 工程签核",
    "",
    ...Object.entries(s.pull.prs).map(
      ([k, p]) =>
        "- " +
        p.author +
        " → " +
        s.reviews[k].employee +
        "：" +
        p.head +
        "（[改动](../engineering/v" +
        s.attempt +
        "/" +
        k +
        ".patch)）",
    ),
    "",
    "QA：" + s.qa.assessment,
    "",
    "CTO：" + s.approval.assessment,
    ...(s.walks?.length
      ? [
          "",
          "## 候选版本走查",
          "",
          ...[s.walks.at(-1).design, s.walks.at(-1).product].flatMap((w) => [
            w.employee + "：" + w.assessment,
            ...w.observations.map(
              (o) => "- " + o.id + " [" + o.result + "] " + o.actual,
            ),
          ]),
        ]
      : []),
    "",
    "集成提交：" + s.merge,
    "",
    "## 模拟器验收 · " + s.evidence.device,
    "",
    ...s.evidence.checks.map(
      (c) =>
        "- " +
        c.id +
        " " +
        c.requirement +
        "（[截图](../evidence/v" +
        s.attempt +
        "/" +
        c.screenshot +
        ")）",
    ),
    "",
    "## 商业验证",
    "",
    s.research.hypothesis,
    "",
    s.research.experiment,
    "",
    s.listing.firstMetric,
    "",
    "限制：" + s.listing.limitations.join("；"),
    "",
    "源码 SHA-256：" + s.digest,
    "",
  ].join("\n");
}
export async function run(
  id,
  {
    agent = deliver,
    check = inspect,
    collect = collectJourney,
    log = console.log,
    service,
    serialRetry = false,
  } = {},
) {
  const dir = runDir(id);
  let office = service;
  return locked(dir, async () => {
    const s = await readRun(id);
    office ??= s.botTeam ? botService() : null;
    const dispatchOnce = (task) =>
      s.botTeam?.[jobs[task.kind].owner]
        ? routeNative(s, task, office)
        : agent(task);
    const recovering = serialRetry ? s.phase : null;
    let queue = Promise.resolve();
    const perform = (task) => {
      if (s.phase !== recovering) return dispatchOnce(task);
      const result = queue.then(() => dispatchOnce(task));
      queue = result.catch(() => {});
      return result;
    };
    if (!s.employeeVersion && !handoffs.has(s.phase)) s.employeeVersion = 1;
    const attachments = s.attachments?.length
      ? await json(join(dir, "attachments", "context.json"))
      : null;
    async function dispatch(kind, key, inputs) {
      log(jobs[kind].owner + " ← " + key);
      const discussed = await taskRoomDirections(s, jobs[kind].owner, key);
      const context = {
        ...(discussed.length ? { projectDirection: discussed } : {}),
        ...([
          "architecture",
          "ui",
          "core",
          "adviseUI",
          "adviseCore",
          "decision",
        ].includes(kind)
          ? {
              scaffold: {
                entry: await readFile(
                  new URL("../ios-template/Product/App.swift", import.meta.url),
                  "utf8",
                ),
                ownership: {
                  ios: "Product/ProductView.swift",
                  platform: "Product/ProductModel.swift",
                },
                constraint:
                  "App.swift 是只读入口。技术决议必须落实到这两个作者之一；没有另一个可以修改入口的员工。",
              },
            }
          : {}),
        ...(s.visualPolicyVersion &&
        ["ui", "design", "designWalk"].includes(kind)
          ? { visualPolicyVersion: 1 }
          : {}),
        ceoDirection: s.direction,
        ...(s.surface ? { deliverySurface: s.surface } : {}),
        ...(s.surface
          ? {
              projectPurpose: s.purpose,
              testEnvironment:
                "独立的新 iOS App，Xcode 构建并在 iPhone 模拟器内执行真实操作。交付演练默认只验这里；CEO、附件或明确的外部依赖若要求真机或现有宿主，继续单独验证。禁止自行添加真机、App Store 或增长承诺。",
            }
          : {}),
        ...(s.ceoReply ? { ceoClarification: s.ceoReply } : {}),
        boardDecisions: s.decisions,
        ...(attachments ? { projectAttachments: attachments } : {}),
        ...inputs,
      };
      if (s.employeeVersion) {
        const memory = await recall(s, jobs[kind].owner, kind, key, context);
        if (memory) context.employeeContext = memory;
      }
      return validate(
        kind,
        await perform({ dir, driver: s.driver, key, kind, inputs: context }),
        context,
      );
    }
    async function wave(items) {
      const results = await Promise.allSettled(
        items.map(async ([kind, inputs, versioned = false]) => {
          const revision = (
            s.extraQA?.targets || (s.extraQA ? ["verify"] : [])
          ).includes(kind)
            ? "-e" + s.extraQA.revision
            : "";
          const key =
            kind +
            (versioned ? "-v" + s.attempt : "") +
            revision +
            (s.fitIntake?.revision > 1 ? "-r" + s.fitIntake.revision : "");
          const output = await dispatch(kind, key, inputs);
          if (
            [
              "reviewUI",
              "reviewCore",
              "verify",
              "approve",
              "designWalk",
              "productWalk",
            ].includes(kind)
          )
            await postReview(dir, s, kind, output, dispatch, kind + revision);
          return output;
        }),
      );
      const failed = results.filter((x) => x.status === "rejected");
      if (failed.length)
        throw Object.assign(
          Error(failed.map((x) => x.reason.message).join("\n")),
          {
            retryable: failed.every((x) => x.reason.retryable === true),
            needsDecision: failed.some((x) => x.reason.needsDecision === true),
          },
        );
      return results.map((x) => x.value);
    }
    async function checkCoverage(revisionKey) {
      const coverage = revisionKey
        ? await dispatch("fitCoverage", "fitCoverage-" + revisionKey, facts(s))
        : (
            await wave([
              ["fitCoverage", facts(s), Boolean(s.discussions?.length)],
            ])
          )[0];
      s.fit.coverage = coverage.checks;
      for (const c of coverage.checks) {
        const external = s.fit.external.some((g) => g.id === c.id);
        if (
          external
            ? c.verdict !== "device_test"
            : c.verdict !== "local_test" || !c.criteriaIds.length
        )
          s.fit.issues.push(c.id + " · 验收用例没有证明用户结果：" + c.reason);
      }
    }
    async function advance() {
      switch (s.phase) {
        case "charter":
          if (s.surface === "existing-ios") {
            block(
              s,
              "交付目标是现有 iOS 宿主。当前工程执行器只支持新 App，不能用独立预览代替。需要 CTO 接入指定仓库、构建和宿主验收入口；团队未创建替代 App。",
            );
            break;
          }
          [s.charter] = await wave([
            [
              "charter",
              s.fitIntake
                ? {
                    technicalEvidence: s.fitIntake.evidence,
                    marketEvidence: s.fitIntake.marketEvidence,
                  }
                : {},
            ],
          ]);
          if (s.charter.blocker.trim()) block(s, s.charter.blocker);
          else move(s, "discovery");
          break;
        case "discovery":
          [s.spec, s.research] = await wave([
            ["product", { charter: s.charter }],
            ["research", { charter: s.charter }],
          ]);
          move(s, "product_review");
          break;
        case "product_review": {
          const gate = await readDeviceGate(id);
          const intake = s.fitIntake || {};
          const inputs = {
            charter: s.charter,
            product: s.spec,
            research: s.research,
            purpose: s.purpose || "product",
            deviceRequirement: gate?.requirement || "",
            feedback: intake.feedback || "",
            externalEvidence: intake.evidence || "",
            priorEngineeringSignoff: !!s.digest,
          };
          const key = "-r" + (intake.revision || 1);
          const plan = await dispatch("fitPlan", "fitPlan" + key, inputs);
          const checks = await Promise.allSettled(
            ["fitTech", "fitQA", "fitDemand"].map((kind) =>
              dispatch(
                kind,
                kind + key,
                kind === "fitDemand"
                  ? {
                      ...inputs,
                      externalEvidence: undefined,
                      marketEvidence: intake.marketEvidence || "",
                      plan,
                    }
                  : { ...inputs, plan },
              ),
            ),
          );
          for (const r of checks) if (r.status === "rejected") throw r.reason;
          s.fit = fitResult(
            plan,
            checks[0].value,
            checks[1].value,
            inputs.externalEvidence,
            checks[2].value,
            inputs.purpose,
            intake.marketEvidence || "",
          );
          if (s.digest && !s.fit.issues.length) {
            await checkCoverage();
            if (
              s.collaborationVersion &&
              JSON.stringify(s.walks?.at(-1)?.goals) !==
                JSON.stringify(s.fit.goals)
            )
              s.fit.issues.push(
                "本次目标与既有候选版本的走查记录不一致，须用新范围立项、实施并重新走查。",
              );
          }
          if (s.fit.issues.length) {
            s.reason = s.fit.issues.join("\n");
            move(s, "product_hold", "产品目标未通过复核；停止工程派单和发布");
          } else {
            if (s.fit.external.length) {
              await save(join(dir, "release", "device-gate.json"), {
                requirement:
                  gate?.requirement || "用当前受测版本逐项验证外部用户结果。",
                goals: s.fit.external,
              });
            }
            delete s.reason;
            move(
              s,
              s.digest ? "ready" : "design",
              "PM 用户结果已由 CTO 和 QA 独立复核",
            );
          }
          break;
        }
        case "design":
          [s.design, s.arch] = await wave([
            [
              "design",
              {
                product: s.spec,
                research: s.research,
                ...(s.fit ? { outcomeContract: s.fit.goals } : {}),
              },
            ],
            [
              "architecture",
              {
                product: s.spec,
                charter: s.charter,
                ...(s.fit ? { outcomeContract: s.fit.goals } : {}),
              },
            ],
          ]);
          {
            const assets = renderArt(s.design.art);
            for (const [k, p] of Object.entries(assetNames))
              await save(join(dir, "design", k + ".png"), assets[p]);
          }
          move(s, "contract");
          break;
        case "contract":
        case "contract_fix": {
          const revisionKey =
            "repair-v" + s.attempt + "-r" + (s.fitIntake?.revision || 1);
          const revising = s.phase === "contract_fix";
          if (revising) {
            s.acceptance = await dispatch(
              "acceptance",
              "acceptance-" + revisionKey,
              {
                ...facts(s),
                reviewerFeedback: s.fit.issues,
                instruction:
                  "按 PM 指出的反例修改 QA 的测试步骤，保持 CEO 目标、用户承诺、需求编号和证据标准。",
              },
            );
            s.fit.issues = [];
          } else
            [s.acceptance] = await wave([
              ["acceptance", facts(s), Boolean(s.discussions?.length)],
            ]);
          if (
            JSON.stringify(s.acceptance.criteria.map((c) => c.id).sort()) !==
            JSON.stringify(s.spec.requirements.map((c) => c.id).sort())
          )
            throw Error(
              "QA 用例没有逐项覆盖产品需求；见 README 的交付修订方式",
            );
          if (s.fit) {
            await checkCoverage(revising ? revisionKey : undefined);
            if (s.fit.issues.length) {
              if (!revising) {
                move(
                  s,
                  "contract_fix",
                  "PM 退回 QA 用例：" + s.fit.issues.join("；"),
                );
                break;
              }
              s.reason = s.fit.issues.join("\n");
              move(s, "product_hold", "成功与反例不能由现有验收区分");
              break;
            }
          }
          if (s.collaborationVersion)
            [s.walkPlan] = await wave([
              ["planWalk", { ...facts(s), localGoals: localGoals(s) }, true],
            ]);
          move(s, "build");
          break;
        }
        case "build": {
          const input = {
            ...facts(s),
            previous: s.attempt > 1 ? { ui: s.ui, core: s.core } : null,
            feedback: s.feedback || "",
            ...(s.walkPlan ? { walkPlan: s.walkPlan } : {}),
            ...(s.attempt > 1 && s.evidence?.projectEvidence
              ? { lastTestedCandidate: s.evidence }
              : {}),
          };
          const mail =
            s.attempt > 1
              ? (await correspondence(dir)).filter(
                  (n) => n.round === s.attempt - 1,
                )
              : [];
          [s.ui, s.core, s.listing] = await wave([
            [
              "ui",
              { ...input, prComments: mail.filter((n) => n.to === "ios") },
              true,
            ],
            [
              "core",
              {
                ...input,
                prComments: mail.filter((n) => n.to === "platform"),
              },
              true,
            ],
            ["listing", facts(s), Boolean(s.discussions?.length)],
          ]);
          if ([s.ui, s.core].some((r) => r.status === "blocked"))
            move(s, "consult");
          // The design and product walkthroughs check the actual screen. A packaged
          // image (or its name appearing in source) does not make it a UI requirement.
          else move(s, "pulls");
          break;
        }
        case "consult": {
          const tasks = [];
          if (s.ui.status === "blocked")
            tasks.push([
              "adviseUI",
              { ...facts(s), question: s.ui.question },
              true,
            ]);
          if (s.core.status === "blocked")
            tasks.push([
              "adviseCore",
              { ...facts(s), question: s.core.question },
              true,
            ]);
          const advice = await wave(tasks);
          const questions = [
            ["ios", s.ui],
            ["platform", s.core],
          ]
            .filter(([, w]) => w.status === "blocked")
            .map(([from, w]) => ({ from, question: w.question }));
          let discussion;
          if (s.collaborationVersion) {
            const input = {
              ...facts(s),
              questions,
              advice,
              ...(s.evidence ? { lastTestedCandidate: s.evidence } : {}),
            };
            const [pm] = await wave([["consultPM", input, true]]);
            const [design] = await wave([
              ["consultDesign", { ...input, pm }, true],
            ]);
            const [qa] = await wave([
              ["consultQA", { ...input, pm, design }, true],
            ]);
            discussion = { round: s.attempt, questions, pm, design, qa };
          }
          const [resolution] = await wave([
            [
              "decision",
              {
                ...facts(s),
                ui: s.ui,
                core: s.core,
                advice,
                ...(discussion ? { discussion } : {}),
              },
              true,
            ],
          ]);
          if (discussion)
            (s.discussions ??= []).push({ ...discussion, resolution });
          const escalated =
            discussion &&
            [discussion.pm, discussion.design, discussion.qa].filter(
              (p) => p.requiresCEO,
            );
          if (escalated?.length) {
            s.reason = escalated.map((p) => p.recommendation).join("；");
            move(s, "product_hold", "会商涉及产品承诺，停止开发：" + s.reason);
          } else if (resolution.blocker.trim()) block(s, resolution.blocker);
          else {
            if (discussion && s.attempt - (s.roundStart || 1) < 2) {
              [s.arch] = await wave([
                [
                  "architecture",
                  {
                    ...facts(s),
                    discussion,
                    resolution,
                    instruction:
                      "根据本轮会商修订双方可实施的接口；如原契约与只读入口冲突，请以入口源码为准。",
                  },
                  true,
                ],
              ]);
            }
            repair(
              s,
              resolution.decision + "；" + resolution.reason,
              discussion ? "contract" : "build",
            );
          }
          break;
        }
        case "pulls": {
          const bytes = await makeSource(s);
          const workspace = join(dir, "engineering", "v" + s.attempt);
          await save(join(workspace, "candidate.zip"), bytes);
          s.pull = await openPulls(workspace, bytes);
          move(s, "test");
          break;
        }
        case "test": {
          const target = evidenceDir(s);
          await mkdir(target, { recursive: true });
          const bytes = await readFile(
            join(dir, "engineering", "v" + s.attempt, "candidate.zip"),
          );
          s.evidence = await check(s, target, bytes);
          await save(join(target, "results.json"), s.evidence);
          if (s.evidence.passed) move(s, "review");
          else repair(s, s.evidence.reason);
          break;
        }
        case "review": {
          const prior = s.walks?.filter((w) => w.round < s.attempt).at(-1);
          const p = s.pull.prs,
            shared = {
              ...facts(s),
              evidence: s.evidence,
              ...(prior
                ? {
                    previousWalkFindings: {
                      design: prior.design.findings,
                      product: prior.product.findings,
                    },
                  }
                : {}),
            };
          const packet = s.collaborationVersion
            ? await walkPacket(dir, s)
            : null;
          const existing =
            packet &&
            s.walks?.findLast(
              (w) =>
                w.round === s.attempt &&
                w.source === packet.source &&
                JSON.stringify(w.heads) === JSON.stringify(packet.heads),
            );
          const extra = s.extraQA;
          if (
            extra &&
            (extra.sourceHash !== s.evidence.sourceHash ||
              s.reviews?.ui?.verdict !== "pass" ||
              s.reviews.ui.head !== p.ui.head ||
              s.reviews?.core?.verdict !== "pass" ||
              s.reviews.core.head !== p.core.head ||
              JSON.stringify(s.qa?.heads) !==
                JSON.stringify([p.ui.head, p.core.head]) ||
              (packet &&
                (!existing ||
                  JSON.stringify(existing.cases) !==
                    JSON.stringify(packet.cases) ||
                  JSON.stringify(existing.goals) !==
                    JSON.stringify(s.fit.goals))))
          )
            throw Error(
              "原评审的源码、提交、场景或截图已经改变，不能沿用同版签核",
            );
          const targets = extra?.targets || (extra ? ["verify"] : null);
          const needed = (kind) => !targets || targets.includes(kind);
          const tasks = [];
          if (needed("reviewUI"))
            tasks.push([
              "reviewUI",
              { ...shared, pr: p.ui, otherImplementation: s.core.swift },
              true,
            ]);
          if (needed("reviewCore"))
            tasks.push([
              "reviewCore",
              { ...shared, pr: p.core, otherImplementation: s.ui.swift },
              true,
            ]);
          if (needed("verify"))
            tasks.push([
              "verify",
              {
                ...shared,
                ui: s.ui.swift,
                core: s.core.swift,
                ...(extra
                  ? {
                      supplemental: extra,
                      ...(packet?.journey ? { packet } : {}),
                    }
                  : {}),
              },
              true,
            ]);
          const last = existing || prior;
          if (packet)
            for (const kind of ["designWalk", "productWalk"])
              if (needed(kind) && (!existing || extra))
                tasks.push([
                  kind,
                  {
                    ...facts(s),
                    packet,
                    localGoals: localGoals(s),
                    previousFindings: last
                      ? {
                          design: last.design.findings,
                          product: last.product.findings,
                        }
                      : null,
                    ...(extra
                      ? {
                          supplemental: extra,
                          projectEvidence: s.evidence.projectEvidence,
                          peerReviews: s.reviews,
                        }
                      : {}),
                  },
                  true,
                ]);
          const outputs = Object.fromEntries(
            (await wave(tasks)).map((r, i) => [tasks[i][0], r]),
          );
          const ui = outputs.reviewUI || s.reviews.ui,
            core = outputs.reviewCore || s.reviews.core,
            qa = outputs.verify || s.qa;
          let w = existing;
          if (
            packet &&
            (!existing ||
              (extra?.walkRevision && existing.revision !== extra.walkRevision))
          ) {
            w = {
              ...packet,
              ...(extra?.walkRevision
                ? { revision: extra.walkRevision, rechecked: targets }
                : {}),
              goals: s.fit?.goals,
              design: {
                ...(outputs.designWalk || existing.design),
                employee: "design",
              },
              product: {
                ...(outputs.productWalk || existing.product),
                employee: "product",
              },
            };
            (s.walks ??= []).push(w);
          }
          s.reviews = {
            ui: { ...ui, head: p.ui.head, employee: jobs.reviewUI.owner },
            core: {
              ...core,
              head: p.core.head,
              employee: jobs.reviewCore.owner,
            },
          };
          s.qa = {
            ...qa,
            heads: [p.ui.head, p.core.head],
            employee: jobs.verify.owner,
          };
          const rejected = [
            ui,
            core,
            qa,
            ...(w ? [w.design, w.product] : []),
          ].filter((x) => x.verdict !== "pass");
          if (
            rejected.length &&
            ui.verdict === "pass" &&
            core.verdict === "pass" &&
            s.evidence.executor === "xcodebuild-xcuitest" &&
            s.driver === "model" &&
            packet
          ) {
            const decision = await dispatch(
              "reviewDisposition",
              "reviewDisposition-v" +
                s.attempt +
                (extra ? "-e" + extra.revision : ""),
              {
                findings: rejected,
                source: packet.source,
                hasJourney: !!packet.journey,
              },
            );
            if (decision.kind !== "implementation") {
              if (
                decision.kind === "simulator_evidence" &&
                !extra &&
                s.walkPlan.scenarios.length
              )
                move(s, "collect_evidence", decision.next);
              else {
                s.observationRequest = {
                  source: packet.source,
                  heads: packet.heads,
                  detail: decision.next,
                };
                block(s, "需要补充实测：" + decision.next);
              }
              break;
            }
          }
          if (rejected.length)
            repair(s, "评审要求返工，按自己 PR 上的评论和处理决定复查。");
          else move(s, "approve");
          break;
        }
        case "collect_evidence": {
          const target = evidenceDir(s),
            checkpoint = join(target, "journey-complete.json");
          let ref;
          try {
            ref = await json(checkpoint);
          } catch (e) {
            if (e.code !== "ENOENT") throw e;
          }
          if (!ref) {
            let r;
            try {
              r = await collect(s, target);
            } catch (e) {
              if (!e.candidateFailure) throw e;
              repair(s, e.message);
              break;
            }
            ref = await journeyRef(target, r.folder);
            await save(checkpoint, ref);
          }
          await reopenEvidence(
            s,
            "已按 PM 原场景在标准与最大辅助字号补测；语音与焦点未观察。",
            ref,
          );
          break;
        }
        case "walkthrough": {
          const packet = await walkPacket(dir, s);
          const prior = (s.walks || []).at(-1);
          const inputs = {
            ...facts(s),
            packet,
            localGoals: localGoals(s),
            qaReport: s.qa.assessment,
            previousFindings: prior
              ? {
                  design: prior.design.findings,
                  product: prior.product.findings,
                }
              : null,
          };
          const [design, product] = await wave([
            ["designWalk", inputs, true],
            ["productWalk", inputs, true],
          ]);
          (s.walks ??= []).push({
            ...packet,
            goals: s.fit?.goals,
            design: { ...design, employee: "design" },
            product: { ...product, employee: "product" },
          });
          if ([design, product].some((w) => w.verdict !== "pass"))
            repair(
              s,
              "候选版本走查退回，按设计师和 PM 的 PR 意见修复并重新走查。",
            );
          else move(s, "approve");
          break;
        }
        case "approve": {
          if (s.collaborationVersion) await verifyWalkFiles(dir, s);
          const [a] = await wave([
            [
              "approve",
              {
                ...facts(s),
                prs: s.pull.prs,
                reviews: s.reviews,
                qa: s.qa,
                ...(s.walks?.length ? { walkthrough: s.walks.at(-1) } : {}),
                evidence: s.evidence,
              },
              true,
            ],
          ]);
          if (a.verdict !== "pass") {
            repair(s, "CTO 要求返工，按自己 PR 上的评论和处理决定复查。");
            break;
          }
          s.approval = {
            ...a,
            employee: jobs.approve.owner,
            heads: [s.pull.prs.ui.head, s.pull.prs.core.head],
          };
          const bytes = await readFile(
            join(evidenceDir(s), "tested-source.zip"),
          );
          s.merge = await integrate(s, bytes, s.approval);
          s.digest = sha(bytes);
          await save(join(dir, "release", "source.zip"), bytes);
          await save(join(dir, "release", "CEO.md"), report(s));
          await save(join(dir, "release", "listing.json"), s.listing);
          move(s, "ready");
          break;
        }
        default:
          throw Error("未知阶段 " + s.phase);
      }
    }
    while (!handoffs.has(s.phase)) {
      try {
        await advance();
      } catch (e) {
        if (!e.needsDecision) throw e;
        block(s, e.message);
      }
      await writeRun(s);
    }
    if (
      s.employeeVersion &&
      s.driver === "model" &&
      milestones.includes(s.phase)
    )
      await reflectProject(s, perform);
    return s;
  }).finally(() => {
    if (!service) office?.close();
  });
}

// Compatibility for the retired pre-PR artwork-name check. Never reopen other blockers or published builds.
const retiredArtworkReason =
  "三轮仍未解阻，请 CEO 重新定范围：客户端主界面缺少设计师交付的 BrandArtwork，请在约定位置展示插画。";
export const canRecheckArtwork = (s) =>
  s.phase === "blocked" &&
  s.reason === retiredArtworkReason &&
  !s.digest &&
  !s.storeStatus &&
  !s.approval &&
  s.ui?.status === "done" &&
  s.core?.status === "done";
export async function recheckArtwork(id) {
  const dir = runDir(id);
  return locked(dir, async () => {
    const s = await readRun(id);
    if (!canRecheckArtwork(s)) throw Error("不属于已撤销的插画模板检查");
    for (const [lane, kind] of [
      ["ios", "ui"],
      ["platform", "core"],
    ]) {
      const k =
        kind +
        "-v" +
        s.attempt +
        (s.fitIntake?.revision > 1 ? "-r" + s.fitIntake.revision : "");
      const work = await json(join(dir, "employees", lane, k, "delivery.json"));
      if (
        work.employee !== lane ||
        work.job !== kind ||
        (work.botId || null) !== (s.botTeam?.[lane] || null) ||
        sha(JSON.stringify(work.output)) !== sha(JSON.stringify(s[kind]))
      )
        throw Error("候选与该轮作者回执不一致");
    }
    move(
      s,
      "pulls",
      "撤销旧模板对插画名称的硬性要求；保留原轮次作者交付，仍须建 PR、实测、走查和签核。",
    );
    delete s.reason;
    await writeRun(s);
    return s;
  });
}

export async function learn(id, agent = deliver, service) {
  return locked(runDir(id), async () => {
    const s = await readRun(id),
      office = service || botService();
    try {
      return await reflectProject(s, (t) =>
        s.botTeam?.[jobs[t.kind].owner] ? routeNative(s, t, office) : agent(t),
      );
    } finally {
      if (!service) office.close();
    }
  });
}

// Preserve the old specification, reviewed source, PRs and signoffs. A review of
// an already integrated candidate cannot silently authorize a changed product.
export const questionTicket = (s) =>
  sha(
    JSON.stringify([
      s.id,
      s.originMission,
      s.phase,
      s.attempt,
      s.fitIntake?.revision,
      s.extraQA?.revision,
      s.evidence?.sourceHash,
      s.pull?.prs?.ui?.head,
      s.pull?.prs?.core?.head,
      s.reason,
      s.observationRequest?.detail,
    ]),
  );
function checkTicket(s, expected) {
  if (expected !== undefined && questionTicket(s) !== expected)
    throw Object.assign(Error("待答问题已经改变，请刷新"), { status: 409 });
}
export async function requestFitReview(
  id,
  feedback,
  evidence = "",
  purpose,
  marketEvidence = "",
  expectedTicket,
) {
  if (
    typeof feedback !== "string" ||
    !feedback.trim() ||
    feedback.length > 4000 ||
    typeof evidence !== "string" ||
    evidence.length > 12000 ||
    typeof marketEvidence !== "string" ||
    marketEvidence.length > 12000
  )
    throw Error("需要项目反馈，可附真实的能力验证记录");
  return locked(runDir(id), async () => {
    const s = await readRun(id);
    checkTicket(s, expectedTicket);
    const clarify =
      (s.phase === "blocked" ||
        (s.phase === "product_hold" && (s.arch || s.pull))) &&
      !s.digest &&
      !s.storeStatus &&
      s.surface !== "existing-ios";
    if (!clarify && (!["ready", "product_hold"].includes(s.phase) || !s.spec))
      throw Error("只能复核工程已签核或产品待返工的项目");
    if (purpose !== undefined && purpose !== s.purpose && purpose !== "trial")
      throw Error("交付演练不能在复核中升级成正式发布");
    if (clarify) {
      await save(
        join(runDir(id), "consultations", "before-v" + s.attempt + ".json"),
        s,
      );
      s.ceoReply = { question: s.reason, answer: feedback.trim() };
      s.roundStart = ++s.attempt;
      for (const key of [
        "charter",
        "spec",
        "research",
        "arch",
        "design",
        "listing",
        "acceptance",
        "walkPlan",
        "pull",
        "ui",
        "core",
        "qa",
        "reviews",
        "evidence",
        "approval",
        "feedback",
        "extraQA",
        "observationRequest",
      ])
        delete s[key];
    }
    if (purpose) s.purpose = purpose;
    s.fitIntake = {
      revision: (s.fitIntake?.revision || 1) + 1,
      feedback: feedback.trim(),
      evidence: evidence.trim(),
      marketEvidence: marketEvidence.trim(),
      purpose: s.purpose || "product",
    };
    s.fitVersion = 1;
    await save(
      join(runDir(id), "product", "intake-r" + s.fitIntake.revision + ".json"),
      s.fitIntake,
    );
    delete s.reason;
    delete s.fit;
    move(
      s,
      clarify ? "charter" : "product_review",
      clarify
        ? "CEO 已答复；COO 带着答复重新派单"
        : "项目反馈已登记；重新核对原始用户目标",
    );
    await writeRun(s);
    return s;
  });
}

// A supplement cannot replace product code, peer review or a rejected observation.
export function pendingObservation(s) {
  if (s.phase !== "blocked" || !s.evidence?.passed) return null;
  if (s.observationRequest?.source === s.evidence.sourceHash)
    return s.observationRequest;
  // Earlier desks persisted the triage result as a history note before the dedicated field existed.
  const prefix = "需要补充实测：";
  return s.extraQA?.sourceHash === s.evidence.sourceHash &&
    s.reason?.startsWith(prefix)
    ? { source: s.evidence.sourceHash, detail: s.reason.slice(prefix.length) }
    : null;
}
async function journeyRef(target, folder) {
  if (!/^journey-[a-zA-Z0-9]{6}$/.test(folder)) throw Error("无效补测目录");
  return {
    folder,
    hash: sha(await readFile(join(target, folder, "receipt.json"))),
  };
}
async function reopenEvidence(s, report, journey) {
  const dir = runDir(s.id),
    w = s.walks?.at(-1),
    heads = s.pull && [s.pull.prs.ui.head, s.pull.prs.core.head];
  if (
    !s.evidence?.passed ||
    s.reviews?.ui?.verdict !== "pass" ||
    s.reviews?.core?.verdict !== "pass" ||
    !heads ||
    s.reviews.ui.head !== heads[0] ||
    s.reviews.core.head !== heads[1] ||
    JSON.stringify(s.qa?.heads) !== JSON.stringify(heads) ||
    (w &&
      (w.round !== s.attempt ||
        w.source !== s.evidence.sourceHash ||
        JSON.stringify(w.heads) !== JSON.stringify(heads))) ||
    typeof report !== "string" ||
    !report.trim() ||
    report.length > 16000 ||
    s.approval ||
    s.digest
  )
    throw Error("只允许补交当前退回版本的实测证据");
  if (
    sha(await readFile(join(evidenceDir(s), "tested-source.zip"))) !==
    s.evidence.sourceHash
  )
    throw Error("受测源码已改变");
  if (journey) await verifiedJourney(dir, s, journey);
  const targets = [
    ["verify", s.qa],
    ["designWalk", w?.design],
    ["productWalk", w?.product],
  ]
    .filter(([, r]) => r?.verdict === "rework")
    .map(([k]) => k);
  if (
    !targets.length ||
    (s.extraQA?.report === report && s.extraQA?.journey?.hash === journey?.hash)
  )
    throw Error("需要新的实测证据及对应的退回意见");
  const revision = (s.extraQA?.revision || 0) + 1;
  s.extraQA = {
    revision,
    targets,
    ...(w ? { walkRevision: revision } : {}),
    sourceHash: s.evidence.sourceHash,
    report,
    priorAssessment: s.qa,
    ...(journey ? { journey } : {}),
  };
  await save(
    join(evidenceDir(s), "supplement-" + revision + ".json"),
    s.extraQA,
  );
  delete s.reason;
  delete s.observationRequest;
  move(s, "review", "收到同版补测证据，交原退回人复查：" + targets.join("、"));
}
export async function requestEvidenceReview(
  id,
  sourceHash,
  report,
  folder,
  expectedTicket,
) {
  const dir = runDir(id);
  return locked(dir, async () => {
    const s = await readRun(id);
    checkTicket(s, expectedTicket);
    if (s.phase !== "blocked" || s.evidence?.sourceHash !== sourceHash)
      throw Error("只允许补交当前退回版本的实测证据");
    await reopenEvidence(
      s,
      report,
      folder ? await journeyRef(evidenceDir(s), folder) : s.extraQA?.journey,
    );
    await writeRun(s);
  });
}
