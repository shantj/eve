// Product-specific release evidence is separate from the local engineering sign-off.
import { join } from "node:path";
import { json, runDir, save, locked } from "./files.mjs";
const file = (id) => join(runDir(id), "release", "device-gate.json");
export async function readDeviceGate(id) {
  try {
    return await json(file(id));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
function complete(goals, results) {
  return (
    Array.isArray(results) &&
    results.length === goals.length &&
    goals.every((goal) =>
      results.some(
        (r) =>
          r?.id === goal.id &&
          r.target === goal.target &&
          r.outcome === "reached" &&
          typeof r.observed === "string" &&
          r.observed.trim() &&
          r.observed.length <= 1000,
      ),
    )
  );
}
export async function confirmDeviceGate(id, digest, evidence, results) {
  return locked(runDir(id), async () => {
    const s = await json(join(runDir(id), "state.json")),
      gate = await readDeviceGate(id);
    if (
      !gate ||
      ["product_review", "product_hold"].includes(s.phase) ||
      !s.digest ||
      digest !== s.digest ||
      typeof evidence !== "string" ||
      !evidence.trim() ||
      evidence.length > 4000
    )
      throw Error("需要当前已验收源码及真机结果记录");
    if (gate.goals?.length && !complete(gate.goals, results))
      throw Error(
        "每个外部目标都必须有实际到达的记录；只打开应用、未验证或失败不能放行",
      );
    await save(file(s.id), {
      ...gate,
      confirmation: {
        source: digest,
        evidence: evidence.trim(),
        ...(gate.goals?.length ? { results } : {}),
        at: new Date().toISOString(),
      },
    });
  });
}
export async function requireDeviceGate(s) {
  const gate = await readDeviceGate(s.id);
  if (
    ["product_review", "product_hold"].includes(s.phase) ||
    s.fit?.issues?.length
  )
    throw Error("产品目标未通过复核，不能发布");
  if (
    s.fit?.external?.length &&
    (!gate || !complete(s.fit.external, gate.confirmation?.results))
  )
    throw Error("缺少当前版本逐项外部目标的真机证据");
  if (
    gate &&
    (!s.digest ||
      gate.confirmation?.source !== s.digest ||
      !gate.confirmation?.evidence ||
      (gate.goals?.length && !complete(gate.goals, gate.confirmation.results)))
  )
    throw Error(
      "本版本尚无真机验证记录。请在项目「交付与发布」核实实际结果后再上传或送审。",
    );
}
