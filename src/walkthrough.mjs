import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { checkpoints } from "./ios.mjs";
import { sha } from "./files.mjs";

// The provider sees screenshots from this tested candidate only. Never accept a
// model-supplied file path or persist base64 images in every employee assignment.
async function shot(dir, round, filename) {
  if (
    !Number.isSafeInteger(round) ||
    round < 1 ||
    !/^(?:case-[1-9]\d*|frame-[1-9]\d*-[1-9]\d*|journey-[a-zA-Z0-9]{6}\/p[01]-case-[1-9]\d*-step-[1-9]\d*)\.png$/.test(
      filename,
    )
  )
    throw Error("无效走查截图");
  const base = await realpath(join(dir, "evidence", "v" + round));
  const file = await realpath(join(base, filename));
  if (file !== join(base, filename)) throw Error("走查截图不属于该候选版本");
  const bytes = await readFile(file);
  if (
    bytes.length < 33 ||
    bytes.length > 12 * 1024 * 1024 ||
    bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
  )
    throw Error("走查需要有效 PNG 截图");
  return bytes;
}
export async function walkPacket(dir, s) {
  const localIds = (s.fit?.goals || [])
    .filter((g) => !s.fit.external.some((e) => e.id === g.id))
    .map((g) => g.id)
    .sort();
  if (
    !s.walkPlan ||
    JSON.stringify(s.walkPlan.scenarios.map((c) => c.id).sort()) !==
      JSON.stringify(localIds)
  )
    throw Error("候选版本缺少 PM 独立用户场景");
  const criteria = [...s.acceptance.criteria, ...(s.walkPlan?.scenarios || [])];
  const results = [...s.evidence.checks, ...(s.evidence.scenarios || [])];
  if (
    !s.evidence.passed ||
    !results.length ||
    results.length !== criteria.length ||
    sha(
      await readFile(
        join(dir, "evidence", "v" + s.attempt, "tested-source.zip"),
      ),
    ) !== s.evidence.sourceHash
  )
    throw Error("缺少同版走查实测记录");
  const cases = [];
  for (const [i, c] of criteria.entries()) {
    const r = results[i];
    if (
      r.id !== c.id ||
      r.passed !== true ||
      r.screenshot !== "case-" + (i + 1) + ".png"
    )
      throw Error("走查实测用例或截图与计划不一致");
    const bytes = await shot(dir, s.attempt, r.screenshot);
    if (r.imageHash && r.imageHash !== sha(bytes))
      throw Error("原始用例截图已改变");
    if (r.frames) {
      if (
        JSON.stringify(r.frames.map((f) => f.step)) !==
        JSON.stringify(checkpoints(c.steps))
      )
        throw Error("走查中间帧不完整");
      for (const f of r.frames)
        if (
          f.screenshot !== "frame-" + (i + 1) + "-" + f.step + ".png" ||
          sha(await shot(dir, s.attempt, f.screenshot)) !== f.imageHash
        )
          throw Error("走查中间帧已改变");
    }
    const owner = i < s.acceptance.criteria.length ? "qa" : "product";
    cases.push({
      id: owner + ":" + r.id,
      scenarioId: r.id,
      owner,
      ...(r.frames ? { frames: r.frames } : {}),
      requirement: c.requirement,
      steps: c.steps,
      screenshot: r.screenshot,
      imageHash: sha(bytes),
    });
  }
  return {
    round: s.attempt,
    source: s.evidence.sourceHash,
    heads: [s.pull.prs.ui.head, s.pull.prs.core.head],
    device: s.evidence.device,
    cases,
    ...(s.evidence.runtime ? { runtime: s.evidence.runtime } : {}),
    ...(s.extraQA?.journey
      ? { journey: await verifiedJourney(dir, s, s.extraQA.journey) }
      : {}),
    external: s.fit?.external || [],
  };
}
export async function imageInputs(dir, packet) {
  // Every original file is checked. Identical images need only be shown once when
  // the accompanying label names every case that produced those exact bytes.
  const unique = new Map();
  const frames = packet.cases.flatMap((c) =>
    (c.frames || []).map((f) => ({ ...f, id: c.id + " · step " + f.step })),
  );
  for (const p of packet.journey?.profiles || [])
    for (const j of p.journeys)
      for (const f of j.frames)
        frames.push({ ...f, id: j.id + " · " + p.size + " · step " + f.step });
  for (const c of [...packet.cases, ...frames]) {
    const bytes = await shot(dir, packet.round, c.screenshot);
    if (sha(bytes) !== c.imageHash) throw Error("走查截图已改变");
    if (!unique.has(c.imageHash))
      unique.set(c.imageHash, {
        ids: [],
        url: "data:image/png;base64," + bytes.toString("base64"),
      });
    unique.get(c.imageHash).ids.push(c.id);
  }
  return [...unique.values()].map(({ ids, url }) => ({
    id: ids.join("、"),
    url,
  }));
}
export function requireWalks(s) {
  const pair = [s.pull.prs.ui.head, s.pull.prs.core.head];
  const w = s.walks?.at(-1);
  if (
    !w ||
    w.round !== s.attempt ||
    w.source !== s.evidence.sourceHash ||
    JSON.stringify(w.heads) !== JSON.stringify(pair) ||
    (w.revision || 0) !== (s.extraQA?.walkRevision || 0) ||
    w.design?.verdict !== "pass" ||
    w.product?.verdict !== "pass" ||
    w.design.employee !== "design" ||
    w.product.employee !== "product"
  )
    throw Error("整合前需要当前两个提交的设计与产品走查通过");
}

// Re-read the evidence instead of trusting a historic pass in state.json.
export async function verifyWalkFiles(dir, s) {
  requireWalks(s);
  const expected = await walkPacket(dir, s),
    stored = s.walks.at(-1);
  if (
    JSON.stringify(stored.cases) !== JSON.stringify(expected.cases) ||
    JSON.stringify(stored.journey) !== JSON.stringify(expected.journey) ||
    JSON.stringify(stored.goals) !== JSON.stringify(s.fit?.goals)
  )
    throw Error("走查截图、验收步骤或目标已经改变，须重新验收");
  return stored;
}

// Import only executor-produced test artifacts for the same source, heads and PM plan.
export async function verifiedJourney(dir, s, ref) {
  if (!/^journey-[a-zA-Z0-9]{6}$/.test(ref.folder)) throw Error("无效补测目录");
  const base = await realpath(join(dir, "evidence", "v" + s.attempt)),
    path = join(base, ref.folder, "receipt.json");
  if ((await realpath(path)) !== path) throw Error("补测目录不属于候选版本");
  const bytes = await readFile(path),
    r = JSON.parse(bytes),
    plan = s.walkPlan.scenarios;
  if (
    sha(bytes) !== ref.hash ||
    r.folder !== ref.folder ||
    r.source !== s.evidence.sourceHash ||
    (s.evidence.appHash && r.appHash !== s.evidence.appHash) ||
    r.planHash !== sha(JSON.stringify(plan)) ||
    JSON.stringify(r.heads) !==
      JSON.stringify([s.pull.prs.ui.head, s.pull.prs.core.head]) ||
    r.originalResult !== s.evidence.result ||
    r.originalDevice?.deviceId !== s.evidence.deviceId ||
    r.voiceOver !== "unobserved" ||
    JSON.stringify(r.profiles.map((p) => p.size)) !==
      JSON.stringify(["large", "accessibility-extra-extra-extra-large"])
  )
    throw Error("补测与原候选、系统或场景不一致");
  for (const [k, p] of r.profiles.entries()) {
    if (
      p.device.osBuildNumber !== r.originalDevice.osBuildNumber ||
      p.device.platform !== "iOS Simulator" ||
      !p.device.deviceId ||
      JSON.stringify(p.journeys.map((j) => j.id)) !==
        JSON.stringify(plan.map((c) => c.id))
    )
      throw Error("补测环境或场景不完整");
    for (const [i, j] of p.journeys.entries()) {
      if (
        JSON.stringify(j.frames.map((f) => f.step)) !==
        JSON.stringify(checkpoints(plan[i].steps))
      )
        throw Error("补测缺少中间帧");
      let prev = p.startedAt;
      for (const f of j.frames) {
        if (
          f.screenshot !==
            ref.folder +
              "/p" +
              k +
              "-case-" +
              (i + 1) +
              "-step-" +
              f.step +
              ".png" ||
          !Number.isFinite(f.timestamp) ||
          f.timestamp < prev ||
          f.timestamp > p.finishedAt ||
          sha(await shot(dir, s.attempt, f.screenshot)) !== f.imageHash
        )
          throw Error("补测步骤、顺序或画面已改变");
        prev = f.timestamp;
      }
    }
  }
  return r;
}
