import { reviewedSource, pendingObservation } from "./company.mjs";
import { readDeviceGate, requireDeviceGate } from "./device-gate.mjs";

// Interpret only receipts that belong to this version. Never infer adoption from shipping.
export async function outcome(s, automation) {
  const released = [
    "ready",
    "signed",
    "prepared",
    "uploading",
    "uploaded",
    "submitting",
    "submitted",
    "listed",
  ].includes(s.phase);
  let walk, invalid, device, deviceProblem;
  if (released && s.collaborationVersion && !s.digest)
    invalid = "本版缺少已签核源码摘要";
  if (released && s.collaborationVersion && s.digest) {
    try {
      await reviewedSource(s);
      walk = s.walks.at(-1);
    } catch (e) {
      invalid = e.code === "ENOENT" ? "已签核的证据文件缺失" : e.message;
    }
    device = await readDeviceGate(s.id);
    if (device || s.fit?.external?.length) {
      try {
        await requireDeviceGate(s);
      } catch (e) {
        deviceProblem = e.message;
      }
    }
  }
  const goals = (s.fit?.goals || []).map((g) => {
    const external = s.fit.external.some((x) => x.id === g.id);
    const ids = s.fit.coverage?.find((c) => c.id === g.id)?.criteriaIds || [];
    const cases =
      walk?.cases.filter((c) =>
        c.owner === "product"
          ? c.scenarioId === g.id
          : ids.includes(c.scenarioId),
      ) || [];
    const observed = walk?.product.observations.find(
      (o) => o.id === g.id && o.result === "seen",
    );
    const manual =
      !deviceProblem &&
      device?.confirmation?.source === s.digest &&
      device?.confirmation?.results?.find(
        (x) =>
          x.id === g.id && x.target === g.target && x.outcome === "reached",
      );
    const local =
      observed &&
      cases.some((c) => c.owner === "product") &&
      ids.length &&
      ids.every((id) =>
        cases.some((c) => c.owner === "qa" && c.scenarioId === id),
      );
    return {
      id: g.id,
      target: g.target,
      proxy: g.proxy,
      status: invalid
        ? "invalid"
        : external
          ? walk && manual
            ? "device_record"
            : "external_pending"
          : local
            ? "tested"
            : "pending",
      observed: external ? manual?.observed : observed?.actual,
      cases: cases.map((c) => ({
        id: c.id,
        index: walk.cases.indexOf(c),
        imageHash: c.imageHash,
        screenshot: c.screenshot,
      })),
      round: walk?.round,
    };
  });
  const assignments = {
    charter: ["COO", "明确交付位置、范围与成功条件"],
    discovery: ["PM / 增长负责人", "定义用户结果，核对需求证据"],
    product_review: [
      "PM / CTO / QA / 增长负责人",
      "分别核对用户结果、技术边界和需求证据",
    ],
    design: ["设计师 / CTO", "确定界面与两个工程岗位之间的接口"],
    contract: ["QA / PM", "给每个用户结果安排独立用例"],
    contract_fix: ["QA / PM", "QA 按 PM 指出的反例修改测试，再交 PM 复核"],
    build: ["iOS 工程师 / 平台工程师", "实现本轮范围，处理上一轮缺陷"],
    consult: ["CTO / PM / 设计师 / QA", "解决工程师提出的问题"],
    pulls: ["两位工程师", "分别提交自己的改动供同行审查"],
    test: ["QA", "在模拟器执行用户操作并保留结果"],
    collect_evidence: [
      "QA",
      "在原 App 上逐步重跑 PM 场景，保留系统版本、字号和连续画面",
    ],
    review: ["同行工程师 / QA / PM / 设计师", "核对当前提交、运行结果和截图"],
    walkthrough: ["PM / 设计师", "走查同一候选版本"],
    approve: ["CTO", "核对评审和实测后决定是否集成"],
  };
  let [owner, next] = assignments[s.phase] || [
    "团队",
    "查看当前阶段的交接记录",
  ];
  let question;
  if (invalid) {
    owner = "QA / CTO";
    next = invalid + "，重新核对候选版本";
  } else if (pendingObservation(s)) {
    owner = "QA / 实测人员";
    next = pendingObservation(s).detail;
  } else if (["product_hold", "blocked"].includes(s.phase)) {
    owner = s.surface === "existing-ios" ? "CTO" : "CEO";
    next = s.reason?.split("\n")[0] || "审核范围与实测证据";
    if (s.surface !== "existing-ios")
      question =
        s.fit?.demand?.verdict === "unknown" && s.purpose === "product"
          ? "是否有可以核验的用户观察？没有则保留暂停，增长岗的最小实验见下方。"
          : "是否有能解决这个缺口的新证据或范围决定？答复将保存在本项目。";
  } else if (automation?.status === "paused") {
    owner = "COO / CEO";
    next = automation.error;
  } else if (automation?.status === "waiting") {
    owner = "COO";
    next =
      "执行环境暂不可用，将在 " +
      new Date(automation.nextAt).toISOString() +
      " 重试";
  } else if (deviceProblem) {
    owner = "QA / CEO";
    next = deviceProblem;
  } else if (
    s.phase === "ready" &&
    (s.purpose === "trial" || s.driver === "demo")
  ) {
    owner = "CEO";
    next = "演练交付可查阅，不进入商店流程";
  } else if (["ready", "signed", "prepared", "uploaded"].includes(s.phase)) {
    owner = "发布负责人 / CEO";
    next = {
      ready: "签名归档当前候选版本",
      signed: "准备商店资料",
      prepared: "审核发布清单后批准上传",
      uploaded: "核对构建及资料后批准提审",
    }[s.phase];
  } else if (["uploading", "submitting", "submitted"].includes(s.phase)) {
    owner = "发布负责人";
    next = "核对 Apple 回执";
  } else if (s.phase === "listed") {
    owner = "增长负责人";
    next = "收集上线后的真实使用结果";
  }
  const impact = (s.impact || [])
    .filter(
      (x) => x.sourceDigest === s.digest && x.metric === s.listing?.firstMetric,
    )
    .at(-1);
  if (s.phase === "listed" && impact && !invalid)
    next = "增长负责人复核观察窗口和比较口径，决定是否继续实验";
  return {
    impact: impact || null,
    firstListedAt: s.firstListedAt || null,
    direction: s.direction,
    surface: s.surface || "new-ios",
    source: walk?.source,
    device: walk?.device,
    executor: s.evidence?.executor || null,
    driver: s.driver,
    goals,
    owner,
    next,
    question: question || null,
    invalid: invalid || null,
    store: s.storeStatus || null,
    growth: impact ? "已有人工登记的观察；未证明因果" : "未衡量",
    metric: s.listing?.firstMetric || s.research?.metric || null,
  };
}
