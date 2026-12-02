// Discovery deals in expected outcomes, not evidence that unbuilt software already works.
export function fitResult(
  plan,
  tech,
  qa,
  suppliedEvidence,
  demand,
  purpose,
  marketEvidence,
) {
  const issues = [...tech.missing, ...qa.missing];
  const external = [];
  for (const goal of plan.goals) {
    const checks = [tech, qa].map((r) =>
      r.checks.find((c) => c.id === goal.id),
    );
    if (checks.some((c) => !c)) throw Error("产品复核未逐项完成");
    const outside =
      goal.dependency === "external" ||
      checks.some((c) => c.verdict === "external");
    if (outside) external.push({ id: goal.id, target: goal.target });
    for (const [i, c] of checks.entries()) {
      if (
        c.verdict === "gap" ||
        (outside &&
          (c.verdict !== "external" ||
            !c.quote.trim() ||
            !suppliedEvidence.includes(c.quote.trim())))
      )
        issues.push(
          goal.id +
            " · " +
            (i ? "QA" : "CTO") +
            "：" +
            c.reason +
            (outside ? "（需要验证目标动作的独立实测记录）" : ""),
        );
    }
  }
  // A plausible story is not an observation. A trial can test delivery without
  // claiming market demand, but may never waive feasibility or functional fit.
  const anchored =
    demand.quote.trim() && marketEvidence.includes(demand.quote.trim());
  const verdict = anchored ? demand.verdict : "unknown";
  if (purpose !== "trial" && verdict !== "supported")
    issues.push(
      (verdict === "contradicted"
        ? "需求受到反证，停止投入："
        : "需求待验证：") +
        demand.experiment +
        "；停止条件：" +
        demand.stopIf,
    );
  return {
    goals: plan.goals,
    tech,
    qa,
    demand: { ...demand, verdict },
    issues: [...new Set(issues)],
    external,
  };
}
