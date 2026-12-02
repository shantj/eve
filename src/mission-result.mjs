// A goal remains the CEO's address. The linked project owns the evidence and release gates.
import {
  readRun,
  reviewedSource,
  pendingObservation,
  requestEvidenceReview,
  requestFitReview,
  questionTicket,
} from "./company.mjs";
import {
  readMission,
  listMissions,
  resultValid,
  candidateText,
  answerMission,
  answerTicket,
} from "./bot-office.mjs";
import { loopState } from "./goal-loop.mjs";
import { outcome } from "./outcome.mjs";
const released = new Set([
  "ready",
  "signed",
  "prepared",
  "uploading",
  "uploaded",
  "submitting",
  "submitted",
  "listed",
]);
const conflict = (message) => Object.assign(Error(message), { status: 409 });
export async function linkedProject(s) {
  if (
    s.phase !== "ios" ||
    s.format !== "ios" ||
    s.nativeProject !== "app-" + s.id.slice(2)
  )
    throw conflict("目标与 iOS 项目不匹配");
  const p = await readRun(s.nativeProject);
  if (p.id !== s.nativeProject || p.originMission !== s.id)
    throw conflict("项目没有相符的来源目标");
  return p;
}
export async function missionSummaries() {
  const rows = await listMissions();
  return Promise.all(
    rows.map(async (s) => {
      if (!s.nativeProject) return s;
      try {
        const p = await linkedProject(s);
        return { ...s, nativePhase: p.phase, needs: replyFor(p)?.kind || null };
      } catch (e) {
        if (e.code !== "ENOENT" && e.status !== 409) throw e;
        return { ...s, nativePhase: "invalid", resultValid: false };
      }
    }),
  );
}
function replyFor(p) {
  if (
    !["blocked", "product_hold"].includes(p.phase) ||
    p.digest ||
    p.storeStatus ||
    p.surface === "existing-ios"
  )
    return null;
  const obs = pendingObservation(p);
  return {
    kind: obs ? "observation" : "decision",
    ticket: questionTicket(p),
    prompt: obs?.detail || p.reason || "请补充需求依据或明确范围。",
  };
}
export async function missionView(id, describe) {
  const s = await readMission(id);
  const artifact = "/api/missions/" + s.id + "/artifact";
  if (!s.nativeProject) {
    const valid = await resultValid(s);
    return {
      ...s,
      resultValid: valid,
      delivery: {
        status: valid === false ? "invalid" : s.phase,
        summary:
          valid === false
            ? "原交付或验收已失效"
            : valid && s.repository
              ? s.repository.id +
                " · " +
                s.repository.branch +
                "：已在原目录应用改动，" +
                s.verification.checks.length +
                " 条宿主入口检查通过。此回执仅覆盖列出的场景。"
              : s.result?.summary ||
                s.question ||
                (s.phase === "ios" ? "正在建立 iOS 项目" : "团队正在处理目标"),
        ...(valid ? { artifact, source: s.result.source } : {}),
        ...(s.phase === "ceo"
          ? {
              reply: {
                kind: "answer",
                prompt: s.question,
                ticket: answerTicket(s),
              },
            }
          : {}),
      },
    };
  }
  let p;
  try {
    p = await linkedProject(s);
  } catch (e) {
    if (e.code !== "ENOENT" && e.status !== 409) throw e;
    return {
      ...s,
      resultValid: false,
      delivery: { status: "invalid", summary: "无法核实原目标关联的 iOS 项目" },
    };
  }
  const native = describe
    ? await describe(p)
    : {
        id: p.id,
        phase: p.phase,
        reason: p.reason,
        attempt: p.attempt,
        automation: await loopState(p.id),
      };
  const ledger = await outcome(p, native.automation);
  native.outcome = ledger;
  const reply = replyFor(p),
    signed =
      released.has(p.phase) &&
      !!p.collaborationVersion &&
      !!ledger.source &&
      ledger.source === p.digest &&
      !ledger.invalid;
  const listed =
    p.phase === "listed" &&
    !!p.firstListedAt &&
    ["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"].includes(
      p.storeStatus?.versionState,
    );
  const goalsMet =
    ledger.goals.length > 0 &&
    ledger.goals.every((g) => ["tested", "device_record"].includes(g.status));
  let status = "working",
    summary = ledger.owner + "：" + ledger.next;
  if (
    ledger.invalid ||
    (released.has(p.phase) && !signed) ||
    (p.phase === "listed" && !listed)
  ) {
    status = "invalid";
    summary = ledger.invalid || "无法核实本版签核或商店回执";
  } else if (reply) {
    status =
      reply.kind === "observation" ? "needs_observation" : "needs_decision";
    summary = reply.prompt;
  } else if (["blocked", "product_hold"].includes(p.phase)) {
    status = "blocked";
    summary = p.reason || ledger.next;
  } else if (native.automation?.status === "paused" && !signed) {
    status = "paused";
    summary = native.automation.error || ledger.next;
  } else if (signed) {
    status = listed
      ? "listed"
      : !goalsMet
        ? "verification_pending"
        : p.purpose === "trial"
          ? "trial_verified"
          : "release_pending";
    summary =
      (listed
        ? "App Store 已确认本版上架。"
        : !goalsMet
          ? "本版源码已签核，仍有用户目标待实测。"
          : p.purpose === "trial"
            ? "演练的 " +
              ledger.goals.length +
              " 项用户目标均有验收记录，源码可下载。"
            : "本版源码已签核，尚未确认上架。") +
      " " +
      (listed
        ? ledger.growth
        : p.purpose === "trial" && goalsMet
          ? "本次不进入商店流程。"
          : ledger.owner + "：" + ledger.next);
  }
  return {
    ...s,
    native,
    resultValid: status === "invalid" ? false : signed ? true : null,
    delivery: {
      status,
      summary,
      owner: ledger.owner,
      goals: ledger.goals,
      store: ledger.store,
      growth: ledger.growth,
      ...(reply ? { reply } : {}),
      ...(signed && status !== "invalid" ? { artifact, source: p.digest } : {}),
      project: p.id,
    },
  };
}
export async function missionArtifact(id) {
  const s = await readMission(id);
  if (s.nativeProject) {
    const p = await linkedProject(s);
    if (!released.has(p.phase) || !p.collaborationVersion)
      throw conflict("原 App 尚无可交付的签核源码");
    if (
      p.phase === "listed" &&
      (!p.firstListedAt ||
        !["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"].includes(
          p.storeStatus?.versionState,
        ))
    )
      throw conflict("找不到对应的上架回执");
    const data = await reviewedSource(p);
    return { data, type: "application/zip", extension: ".zip" };
  }
  if (!(await resultValid(s))) throw Error("作品或对应版本的验收凭据已失效");
  return {
    data: await candidateText(s, s.result.source),
    type: "text/plain",
    extension:
      s.format === "repository"
        ? ".json"
        : s.format === "module"
          ? ".js"
          : ".md",
  };
}
export async function replyToMission(id, body, resume) {
  const s = await readMission(id);
  if (!s.nativeProject) {
    if (body.kind && body.kind !== "answer") throw conflict("目标没有此类问题");
    return answerMission(id, body.answer, body.ticket);
  }
  const p = await linkedProject(s),
    q = replyFor(p);
  if (!q || body.kind !== q.kind || !body.ticket || q.ticket !== body.ticket)
    throw conflict("此问题已改变，请刷新原目标");
  if (q.kind === "observation")
    await requestEvidenceReview(
      p.id,
      p.evidence.sourceHash,
      body.answer,
      undefined,
      body.ticket,
    );
  else
    await requestFitReview(
      p.id,
      body.answer,
      body.evidence,
      undefined,
      body.marketEvidence,
      body.ticket,
    );
  await resume(p.id);
  return s;
}
