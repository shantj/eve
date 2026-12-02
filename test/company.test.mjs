import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  readdir,
  readFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { PNG } from "pngjs";
import { fixture, direction } from "../examples/demo.mjs";
const temp = await mkdtemp(join(tmpdir(), "eve-company-test-"));
process.env.EVE_HOME = join(temp, "runs");
const { create, run, readRun, reviewedSource, memo, writeRun } = await import(
  "../src/company.mjs"
);
const { gate } = await import("../src/pulls.mjs");
const { jobs, roster } = await import("../src/roles.mjs");
const { sha, runDir } = await import("../src/files.mjs");
const { ship, prepare } = await import("../src/publish.mjs");
after(() => rm(temp, { recursive: true, force: true }));
const log = () => {};
async function probe(s, dir, bytes) {
  await writeFile(join(dir, "tested-source.zip"), bytes);
  const cases = [...s.acceptance.criteria, ...s.walkPlan.scenarios];
  const results = await Promise.all(
    cases.map(async (c, i) => {
      const screenshot = "case-" + (i + 1) + ".png";
      await writeFile(
        join(dir, screenshot),
        PNG.sync.write(new PNG({ width: 2, height: 2 })),
      );
      return { id: c.id, requirement: c.requirement, screenshot, passed: true };
    }),
  );
  return {
    passed: true,
    device: "contract test double",
    checks: results.slice(0, s.acceptance.criteria.length),
    scenarios: results.slice(s.acceptance.criteria.length),
    sourceHash: sha(bytes),
  };
}

test("nine independent employee requests overlap, persist deliveries, resume failed sibling, and merge exact reviewed commits", async (t) => {
  let active = 0,
    peak = 0;
  const calls = [];
  let failResearch = true;
  const http = createServer(async (req, res) => {
    if (req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    let buf = "";
    for await (const chunk of req) buf += chunk;
    const body = JSON.parse(buf);
    const kind = body.response_format.json_schema.name;
    const employee = jobs[kind].owner;
    const content = body.messages[1].content;
    const inputs = JSON.parse(
      typeof content === "string" ? content : content[0].text,
    );
    if (["designWalk", "productWalk"].includes(kind))
      assert.equal(
        content.filter(
          (x) =>
            x.type === "image_url" &&
            x.image_url.url.startsWith("data:image/png;base64,"),
        ).length,
        new Set(inputs.packet.cases.map((c) => c.imageHash)).size,
      );
    if (["designWalk", "productWalk"].includes(kind)) {
      const ids = content
        .filter((x) => x.type === "text" && x.text.startsWith("模拟器截图："))
        .flatMap((x) => x.text.slice("模拟器截图：".length).split("、"));
      assert.deepEqual(ids.sort(), inputs.packet.cases.map((x) => x.id).sort());
    }
    calls.push({
      kind,
      employee,
      model: body.model,
      effort: body.reasoning_effort,
      inputs,
    });
    active++;
    peak = Math.max(active, peak);
    await new Promise((r) => setTimeout(r, 20));
    active--;
    if (kind === "research" && failResearch) {
      failResearch = false;
      res.writeHead(503).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        model: body.model,
        choices: [
          {
            message: {
              content: JSON.stringify(
                kind.startsWith("reflect_")
                  ? {
                      lessons: [
                        {
                          sourceKey: inputs.materials[0].key,
                          quote: inputs.materials[0].excerpts[0],
                          lesson: "换项目时仍需分别验证初始和恢复后的轮数",
                          title: "先验证重开恢复",
                          when: "专注轮次或离线计数",
                          tags: ["专注轮次"],
                          steps: ["先记两轮，再重开比较"],
                          check: "应看到原值",
                          relation: "new",
                          revise: "",
                          revisionReason: "",
                          failureQuote: "",
                        },
                      ],
                    }
                  : kind === "fitDemand"
                    ? {
                        ...(await fixture(kind)),
                        verdict: "supported",
                        quote: "用户实测：记录步骤减少",
                      }
                    : kind === "designWalk" && !inputs.validationFeedback
                      ? { ...(await fixture(kind, inputs)), observations: [] }
                      : await fixture(
                          kind,
                          ["designWalk", "productWalk"].includes(kind)
                            ? inputs
                            : undefined,
                        ),
              ),
            },
          },
        ],
      }),
    );
  });
  await new Promise((r) => http.listen(0, "127.0.0.1", r));
  t.after(
    () =>
      new Promise((r) => {
        http.closeAllConnections();
        http.close(r);
      }),
  );
  process.env.EVE_MODEL_URL = "http://127.0.0.1:" + http.address().port + "/v1";
  delete process.env.EVE_MODEL;
  delete process.env.EVE_REASONING_EFFORT;
  process.env.EVE_MODEL_QA = "gpt-6.2-sol";
  process.env.EVE_REASONING_EFFORT_QA = "medium";
  process.env.EVE_REASONING_EFFORT_RELEASE = "provider";
  process.env.EVE_MODEL_CTO = "test-architecture";
  await memo("首发只支持离线使用");
  const s = await create(direction, "model", {}, [], "", {
    marketEvidence: "用户实测：记录步骤减少",
  });
  await assert.rejects(run(s.id, { check: probe, log }), /503/);
  assert.equal((await readRun(s.id)).phase, "discovery");
  const done = await run(s.id, { check: probe, log });
  assert.equal(done.phase, "ready");
  assert.equal(
    calls.filter(
      (c) =>
        c.kind === "designWalk" &&
        c.inputs.validationFeedback?.prior.observations.length === 0,
    ).length,
    1,
  );
  const { profile: employeeProfile, recall } = await import(
    "../src/employee-memory.mjs"
  );
  const later = await create("另一个专注轮次产品", "model");
  for (const owner of Object.keys(roster)) {
    const [card] = (await employeeProfile(owner)).records;
    assert.equal(card.owner, owner);
    const { memories } = await recall(
      later,
      owner,
      card.sourceJob,
      "transfer-check",
      {},
    );
    assert.deepEqual(
      memories.map((m) => [m.project, m.id]),
      [[s.id, card.id]],
    );
    assert.equal(memories[0].skill.check, "应看到原值");
  }
  assert.equal(calls.filter((x) => x.kind === "product").length, 1);
  assert.ok(peak >= 2);
  for (const c of calls) {
    if (c.employee === "qa")
      assert.deepEqual([c.model, c.effort], ["gpt-6.2-sol", "medium"]);
    else if (c.employee === "release")
      assert.deepEqual([c.model, c.effort], ["gpt-6.2-astra", undefined]);
    else if (c.employee !== "cto")
      assert.deepEqual([c.model, c.effort], ["gpt-6.2-astra", "high"]);
  }
  assert.equal(
    new Set(calls.map((x) => x.employee)).size,
    Object.keys(roster).length,
  );
  assert.ok(
    calls
      .filter((x) => x.employee === "cto")
      .every((x) => x.model === "test-architecture"),
  );
  assert.ok(
    calls.every(
      (x) => x.inputs.boardDecisions.at(-1).text === "首发只支持离线使用",
    ),
  );
  assert.equal(
    (await readdir(join(temp, "runs", s.id, "employees"))).length,
    9,
  );
  assert.equal(sha(await reviewedSource(done)), done.digest);
  assert.throws(
    () =>
      gate(
        done.pull.prs,
        { ...done.reviews, ui: { ...done.reviews.ui, employee: "ios" } },
        done.qa,
        done.approval,
      ),
    /交叉评审/,
  );
  assert.throws(
    () =>
      gate(
        done.pull.prs,
        { ...done.reviews, core: { ...done.reviews.core, head: "stale" } },
        done.qa,
        done.approval,
      ),
    /交叉评审/,
  );
  assert.throws(
    () =>
      gate(done.pull.prs, done.reviews, done.qa, {
        ...done.approval,
        employee: "qa",
      }),
    /批准/,
  );
  await assert.rejects(ship(done.id, "upload", "bogus"), /当前阶段/);
  // Prepare an offline release fixture and ensure modified store assets cannot pass the publishing gate.
  const png = Buffer.alloc(24);
  Buffer.from("89504e470d0a1a0a", "hex").copy(png);
  png.writeUInt32BE(1320, 16);
  png.writeUInt32BE(2868, 20);
  const shot = join(temp, "shot.png");
  await writeFile(shot, png);
  done.ipa = join(temp, "fixture.ipa");
  await writeFile(done.ipa, "offline-ipa");
  done.ipaHash = sha("offline-ipa");
  done.phase = "signed";
  done.team = "TESTTEAM01";
  await writeRun(done);
  const profile = join(temp, "profile.json");
  await writeFile(
    profile,
    JSON.stringify({
      supportURL: "https://example.org/support",
      privacyURL: "https://example.org/privacy",
      firstName: "Test",
      lastName: "Example",
      email: "qa@example.org",
      phone: "+12345678",
      releaseAfterApproval: false,
      screenshots: [shot],
    }),
  );
  const prepared = await prepare(done.id, profile);
  await assert.rejects(ship(done.id, "upload", "bogus"), /完整 SHA/);
  await writeFile(
    join(prepared.submission, "metadata", "extra.txt"),
    "unapproved",
  );
  await assert.rejects(
    ship(done.id, "upload", prepared.releaseHash),
    /文件清单/,
  );
  await writeFile(join(temp, "runs", s.id, "release/source.zip"), "tampered");
  await assert.rejects(reviewedSource(done), /摘要/);
});
test("blocked UI engineer gets advice from the platform engineer, CTO resolves; new PRs after QA rejection", async () => {
  const s = await create(direction, "demo");
  let ui = 0,
    qa = 0;
  const timeline = [];
  const agent = async ({ kind, inputs }) => {
    timeline.push(kind);
    if (kind === "ui" && ui++ === 0)
      return {
        status: "blocked",
        swift: "",
        implementation: "",
        question: "持久化初始化由哪层负责？",
      };
    if (kind === "adviseUI") {
      assert.match(inputs.question, /初始化/);
      return { advice: "由模型构造器恢复数据", tradeoff: "界面无需访问存储" };
    }
    if (kind === "decision") {
      assert.match(inputs.advice[0].advice, /构造器/);
      return {
        decision: "由模型初始化，视图调用 record",
        reason: "单一状态所有者",
        blocker: "",
      };
    }
    if (kind === "verify" && qa++ === 0)
      return {
        verdict: "rework",
        assessment: "需要改进",
        findings: [{ pr: "ui", comment: "复查归零时按钮状态" }],
      };
    if (kind === "ui" && ui === 2) assert.match(inputs.feedback, /模型初始化/);
    if (kind === "ui" && ui === 3)
      assert.ok(
        inputs.prComments.some(
          (n) =>
            n.from === "qa" &&
            n.receipt.employee === "ios" &&
            n.findings.includes("复查归零时按钮状态"),
        ),
      );
    if (kind === "core")
      assert.ok(
        !inputs.prComments.some((n) =>
          n.findings.includes("复查归零时按钮状态"),
        ),
      );
    return fixture(
      kind,
      ["designWalk", "productWalk"].includes(kind) ? inputs : undefined,
    );
  };
  const done = await run(s.id, { agent, check: probe, log });
  assert.equal(done.phase, "ready");
  assert.equal(done.attempt, 3);
  assert.ok(timeline.indexOf("adviseUI") < timeline.indexOf("decision"));
  assert.equal(timeline.filter((k) => k === "approve").length, 1);
  assert.equal(timeline.filter((k) => k === "reviewCore").length, 2);
  // Even when QA rejects a tested candidate, PM and design must see it.
  assert.deepEqual(
    done.walks.map((w) => w.round),
    [2, 3],
  );
  for (const kind of ["designWalk", "productWalk"])
    assert.equal(timeline.filter((k) => k === kind).length, 2);
});
test("three failed simulator gates stop at CEO; neither reviewer nor CTO can wave them through", async () => {
  const s = await create(direction, "demo"),
    calls = [];
  const final = await run(s.id, {
    agent: async ({ kind }) => {
      calls.push(kind);
      return fixture(kind);
    },
    check: async () => ({ passed: false, reason: "重开后状态丢失" }),
    log,
  });
  assert.equal(final.phase, "blocked");
  assert.equal(final.attempt, 3);
  assert.ok(!calls.includes("approve"));
  assert.ok(!calls.includes("reviewUI"));
  await assert.rejects(reviewedSource(final));
});

test("design and PM veto the tested candidate; both authors receive targeted findings and both reviewers recheck the replacement", async () => {
  const s = await create(direction, "demo"),
    approved = [],
    updated = [],
    inspected = [];
  const agent = async ({ kind, inputs }) => {
    if (kind === "ui" || kind === "core") {
      if (inputs.previous) updated.push([kind, inputs.prComments]);
      return fixture(kind);
    }
    if (kind === "designWalk" || kind === "productWalk") {
      const walk = await fixture(kind, inputs);
      inspected.push([kind, inputs.packet.round, inputs.previousFindings]);
      if (inputs.packet.round === 1) {
        walk.verdict = "rework";
        walk.observations[0].result = "issue";
        walk.findings = [
          {
            pr: kind === "designWalk" ? "ui" : "core",
            comment: kind === "designWalk" ? "数字被裁切" : "重开后的轮数不对",
          },
        ];
      }
      return walk;
    }
    if (kind === "approve") approved.push(inputs.walkthrough.round);
    return fixture(kind);
  };
  const done = await run(s.id, { agent, check: probe, log });
  assert.equal(done.phase, "ready");
  assert.deepEqual(approved, [2]);
  assert.equal(inspected.length, 4);
  assert.ok(
    inspected
      .filter((x) => x[1] === 2)
      .every((x) => x[2].design.length && x[2].product.length),
  );
  assert.ok(
    updated.find(
      ([k, rows]) =>
        k === "ui" &&
        rows.some((r) => r.from === "design" && r.receipt.employee === "ios"),
    ),
  );
  assert.ok(
    updated.find(
      ([k, rows]) =>
        k === "core" &&
        rows.some(
          (r) => r.from === "product" && r.receipt.employee === "platform",
        ),
    ),
  );
  const { requireWalks, imageInputs } = await import("../src/walkthrough.mjs");
  const w = done.walks.at(-1);
  const { outcome } = await import("../src/outcome.mjs");
  const ledger = await outcome(done);
  assert.ok(ledger.goals.length > 0);
  assert.ok(
    ledger.goals.every((g) => g.status === "tested" && g.cases.length >= 2),
  );
  assert.equal(ledger.growth, "未衡量");
  assert.doesNotThrow(() => requireWalks(done));
  assert.throws(
    () => requireWalks({ ...done, walks: [done.walks[0]] }),
    /走查/,
  );
  assert.throws(
    () =>
      requireWalks({
        ...done,
        evidence: { ...done.evidence, sourceHash: "other" },
      }),
    /走查/,
  );
  await writeFile(
    join(temp, "runs", s.id, "evidence", "v2", w.cases[0].screenshot),
    "missing pixels",
  );
  await assert.rejects(imageInputs(join(temp, "runs", s.id), w), /PNG|改变/);
  await assert.rejects(reviewedSource(done), /PNG|改变/);
  assert.ok(
    (await outcome(done)).goals.every(
      (g) => g.status === "invalid" && !g.cases.length,
    ),
  );
});
test("a scenario the engineers cannot deliver goes to PM, design and QA; CTO cannot silently change the CEO promise", async () => {
  const s = await create(direction, "demo"),
    seen = [];
  const agent = async ({ kind, inputs }) => {
    seen.push(kind);
    if (kind === "ui")
      return {
        status: "blocked",
        swift: "",
        implementation: "",
        question: "离线设备无法完成必需的外部动作",
      };
    if (kind === "consultPM")
      return {
        requiresCEO: true,
        recommendation: "只能打开入口，改变了约定结果",
      };
    if (kind === "consultDesign") assert.equal(inputs.pm.requiresCEO, true);
    if (kind === "consultQA") assert.ok(inputs.design.recommendation);
    if (kind === "decision") assert.ok(inputs.discussion.qa.recommendation);
    return fixture(kind);
  };
  const done = await run(s.id, {
    agent,
    log,
    check: () => assert.fail("应先停止开发"),
  });
  assert.equal(done.phase, "product_hold");
  assert.equal(done.discussions[0].questions[0].from, "ios");
  assert.match(done.reason, /改变/);
  assert.equal(seen.includes("approve"), false);
});

test("product walkthrough cannot present a simulator handoff as a verified external outcome", async () => {
  const { validate } = await import("../src/roles.mjs");
  const input = {
    localGoals: [{ id: "local" }],
    packet: { external: [{ id: "external" }] },
  };
  const row = (id, result) => ({ id, result, actual: "仅观察到跳转提示" });
  const review = {
    verdict: "pass",
    assessment: "本机走查通过，外部动作未验证",
    observations: [row("local", "seen"), row("external", "external_pending")],
    findings: [],
  };
  assert.doesNotThrow(() => validate("productWalk", review, input));
  assert.throws(
    () =>
      validate(
        "productWalk",
        {
          ...review,
          observations: [row("local", "seen"), row("external", "seen")],
        },
        input,
      ),
    /走查/,
  );
  assert.throws(
    () =>
      validate(
        "productWalk",
        { ...review, observations: [row("local", "seen")] },
        input,
      ),
    /走查/,
  );
});
test("retry runs the failed native phase one assignment at a time without serializing later phases", async () => {
  const { deliver } = await import("../src/drivers.mjs");
  const s = await create(direction, "demo");
  let concurrent = 0,
    phase = "charter",
    max = {};
  const agent = async (task) => {
    if (task.kind === "product") phase = "discovery";
    if (task.kind === "fitPlan") phase = "product_review";
    if (task.kind === "design") phase = "design";
    const key = phase;
    max[key] = Math.max(max[key] || 0, ++concurrent);
    try {
      await new Promise((r) => setTimeout(r, 15));
      return await deliver(task);
    } finally {
      concurrent--;
    }
  };
  let fail = true;
  await assert.rejects(
    run(s.id, {
      agent: async (t) => {
        if (t.kind === "fitTech" && fail) {
          fail = false;
          throw Object.assign(Error("upstream"), { retryable: true });
        }
        return agent(t);
      },
      check: probe,
      log,
    }),
  );
  assert.equal((await readRun(s.id)).phase, "product_review");
  max = {};
  phase = "product_review";
  const done = await run(s.id, { agent, check: probe, log, serialRetry: true });
  assert.equal(done.phase, "ready");
  assert.equal(max.product_review, 1);
  assert.ok(max.design >= 2);
});
test("packaged artwork is not a mandatory UI element: respect a design that keeps the exercise screen text-only", async () => {
  const { assignment } = await import("../src/roles.mjs");
  const s = await create("单屏文字练习，不展示插画", "demo");
  let walked = false;
  const agent = async ({ kind, inputs }) => {
    const out = await fixture(kind, inputs);
    if (kind === "design")
      out.layout = "仅文字练习。本页不展示插画，随包保留。";
    if (kind === "ui") {
      assert.doesNotMatch(
        assignment(kind, inputs).instructions,
        /在主界面使用 Image/,
      );
      if (out.status === "done")
        out.swift = out.swift
          .split("\n")
          .filter((l) => !l.includes("BrandArtwork"))
          .join("\n");
    }
    if (kind === "designWalk") walked = true;
    return out;
  };
  const result = await run(s.id, { agent, check: probe, log });
  assert.equal(result.phase, "ready");
  assert.ok(walked);
  assert.ok(result.design.art);
  assert.doesNotMatch(result.ui.swift, /BrandArtwork/);
});
test("legacy recheck only reopens the retired artwork block with the same two author receipts; approval is still pending", async () => {
  const { recheckArtwork } = await import("../src/company.mjs");
  const s = await create("text only", "demo");
  Object.assign(s, {
    phase: "blocked",
    attempt: 3,
    reason: "other blocker",
    ui: { status: "done", swift: "view" },
    core: { status: "done", swift: "model" },
  });
  await writeRun(s);
  await assert.rejects(recheckArtwork(s.id), /不属于/);
  s.reason =
    "三轮仍未解阻，请 CEO 重新定范围：客户端主界面缺少设计师交付的 BrandArtwork，请在约定位置展示插画。";
  await writeRun(s);
  const { save } = await import("../src/files.mjs");
  for (const [employee, job] of [
    ["ios", "ui"],
    ["platform", "core"],
  ]) {
    await save(
      join(runDir(s.id), "employees", employee, job + "-v3", "delivery.json"),
      { employee, job, output: s[job] },
    );
  }
  s.ui.swift = "changed";
  await writeRun(s);
  await assert.rejects(recheckArtwork(s.id), /不一致/);
  s.ui.swift = "view";
  await writeRun(s);
  const r = await recheckArtwork(s.id);
  assert.equal(r.phase, "pulls");
  assert.equal(r.digest, undefined);
  assert.equal(r.approval, undefined);
});

test("evidence-only rejection reruns the original candidate, returns to its reviewers, and never turns missing speech into approval", async () => {
  const { requestEvidenceReview, evidenceDir } = await import(
    "../src/company.mjs"
  );
  const { save } = await import("../src/files.mjs");
  const { checkpoints } = await import("../src/ios.mjs");
  const { verifiedJourney } = await import("../src/walkthrough.mjs");
  const { correspondence } = await import("../src/review-mail.mjs");
  const s = await create(direction, "model", {}, [], "", { purpose: "trial" }),
    calls = [];
  let collected = 0;
  const agent = async ({ kind, key, inputs }) => {
    calls.push(key);
    if (kind === "reviewDisposition")
      return {
        kind: inputs.hasJourney ? "observation" : "simulator_evidence",
        next: inputs.hasJourney ? "QA 需实听朗读" : "QA 需补字号与同会话画面",
      };
    const r = await fixture(kind, kind === "ui" ? undefined : inputs);
    if (["designWalk", "verify"].includes(kind)) {
      r.verdict = "rework";
      r.findings = [{ pr: "ui", comment: "VoiceOver 未实际观察" }];
      if (r.observations) r.observations[0].result = "issue";
      if (inputs.supplemental)
        assert.equal(inputs.packet.journey.voiceOver, "unobserved");
    }
    return r;
  };
  const check = async (s, dir, b) => ({
    ...(await probe(s, dir, b)),
    deviceId: "unit-sim",
    executor: "xcodebuild-xcuitest",
    result: "unit.xcresult",
  });
  const collect = async (s, target) => {
    collected++;
    const folder = "journey-mock01",
      cases = s.walkPlan.scenarios,
      d = {
        deviceId: "unit-sim",
        osBuildNumber: "fixture",
        platform: "iOS Simulator",
      };
    const r = {
      folder,
      source: s.evidence.sourceHash,
      heads: [s.pull.prs.ui.head, s.pull.prs.core.head],
      planHash: sha(JSON.stringify(cases)),
      originalResult: s.evidence.result,
      originalDevice: d,
      voiceOver: "unobserved",
      profiles: [],
    };
    const image = PNG.sync.write(new PNG({ width: 2, height: 2 }));
    for (const [k, size] of [
      "large",
      "accessibility-extra-extra-extra-large",
    ].entries()) {
      const p = {
        size,
        device: d,
        startedAt: 1,
        finishedAt: 200,
        journeys: [],
      };
      for (const [i, c] of cases.entries()) {
        const frames = [];
        for (const step of checkpoints(c.steps)) {
          const name =
            folder + "/p" + k + "-case-" + (i + 1) + "-step-" + step + ".png";
          await save(join(target, name), image);
          frames.push({
            step,
            screenshot: name,
            imageHash: sha(image),
            timestamp: 10 + step,
          });
        }
        p.journeys.push({ id: c.id, frames });
      }
      r.profiles.push(p);
    }
    await save(join(target, folder, "receipt.json"), r);
    return r;
  };
  const done = await run(s.id, { agent, check, collect, log });
  assert.equal(done.phase, "blocked");
  assert.equal(done.attempt, 1);
  assert.equal(collected, 1);
  assert.deepEqual(done.extraQA.targets, ["verify", "designWalk"]);
  assert.ok(!done.approval && !done.digest);
  assert.deepEqual(
    done.walks.map((w) => [
      w.revision || 0,
      w.design.verdict,
      w.product.verdict,
    ]),
    [
      [0, "rework", "pass"],
      [1, "rework", "pass"],
    ],
  );
  assert.deepEqual(
    calls.filter((k) => /^(reviewUI|reviewCore|productWalk)-v/.test(k)).sort(),
    ["productWalk-v1", "reviewCore-v1", "reviewUI-v1"],
  );
  assert.deepEqual(
    calls.filter((k) => /^designWalk-v/.test(k)),
    ["designWalk-v1", "designWalk-v1-e1"],
  );
  const { targets, journey, report } = done.extraQA,
    dir = runDir(s.id);
  const mail = await correspondence(dir);
  assert.equal(
    mail.filter((m) => m.from === "design" && m.pr === "ui" && m.receipt)
      .length,
    2,
  );
  await assert.rejects(
    requestEvidenceReview(s.id, done.evidence.sourceHash, report),
    /新的/,
  );
  assert.match(
    (await (await import("../src/outcome.mjs")).outcome(done)).owner,
    /QA/,
  );
  await assert.rejects(
    verifiedJourney(
      dir,
      { ...done, evidence: { ...done.evidence, sourceHash: "wrong" } },
      journey,
    ),
    /不一致/,
  );
  const f = done.walks.at(-1).journey.profiles[0].journeys[0].frames[0];
  await save(join(evidenceDir(done), f.screenshot), "tampered");
  await assert.rejects(
    requestEvidenceReview(s.id, done.evidence.sourceHash, "new evidence"),
    /PNG|改变/,
  );
  assert.deepEqual((await readRun(s.id)).extraQA.targets, targets);
});
