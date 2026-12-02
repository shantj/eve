import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
  mkdir,
  symlink,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeFixture } from "./fixtures/ios-repository.mjs";
const tmp = await mkdtemp(join(tmpdir(), "eve-existing-app-"));
process.env.EVE_HOME = join(tmp, "runs");
const {
  registerRepository,
  bindRepository,
  requireHostWalks,
  inspectRepository,
} = await import("../src/repository.mjs");
const { iosCase, assertHostFrame } = await import("../src/host-ios.mjs");
const { sha } = await import("../src/files.mjs");
const { suite } = await import("../src/ios.mjs");
const o = await import("../src/bot-office.mjs");
const { applyTurn } = await import("../src/bot-turn.mjs");
after(() => rm(tmp, { recursive: true, force: true }));
test(
  "原 App 构建配置须固定，六岗中两份前置方案先交接再实现",
  { skip: process.platform !== "darwin" },
  async () => {
    const { profile, entry, dir, git, goal } = await makeFixture(tmp);
    const detected = await inspectRepository(dir);
    assert.deepEqual(detected.write, ["Journal.swift"]);
    assert.equal(detected.checks[0].bundleId, entry.bundleId);
    assert.equal(detected.branch, "winter");
    await registerRepository(profile);
    await assert.rejects(
      registerRepository({
        ...profile,
        id: "unscoped",
        checks: [{ ...entry, testData: "personal" }],
      }),
      /合成数据/,
    );
    await assert.rejects(
      registerRepository({
        ...profile,
        id: "editable-graph",
        write: [entry.project + "/project.pbxproj"],
      }),
      /不允许改构建规则/,
    );
    const scheme = join(
      dir,
      entry.project,
      "xcshareddata/xcschemes/WinterJournal.xcscheme",
    );
    const old = await readFile(scheme);
    await writeFile(scheme, Buffer.concat([old, Buffer.from(" ")]));
    await assert.rejects(bindRepository(profile.id), /未提交修改/);
    await writeFile(scheme, old);
    const s = await o.createMission({ goal, repository: profile.id });
    const decision = async (id, kind, action, to, items, content = "") => {
      const state = await o.readMission(s.id),
        m = state.mail.find(
          (m) => m.status === "queued" && m.to === id && m.kind === kind,
        );
      await applyTurn(
        s.id,
        await o.readBot(id),
        m,
        { action, to, text: "handoff", content, items },
        { pid: process.pid, model: "fixture" },
      );
    };
    const roles = [
      "engineer-a",
      "engineer-b",
      "qa",
      "product-reviewer",
      "design-reviewer",
    ];
    const staff = roles.map((id) => ({ criterion: "job", evidence: id }));
    await assert.rejects(
      decision("lead", "staff", "staff", "repository", staff.slice(0, 3)),
      /PM、设计师/,
    );
    await decision("lead", "staff", "staff", "repository", staff);
    await decision("lead", "goal", "plan", "engineer-a", [
      { evidence: "public goal without the private question" },
    ]);
    let st = await o.readMission(s.id);
    assert.deepEqual(
      st.mail.filter((m) => m.status === "queued").map((m) => m.kind),
      ["product-brief"],
    );
    const criterion = [
      { criterion: "C1", evidence: "Check public goal, no private text" },
    ];
    await decision("product-reviewer", "product-brief", "brief", "", criterion);
    await decision("design-reviewer", "design-brief", "brief", "", criterion);
    st = await o.readMission(s.id);
    assert.equal(st.briefs.product.by, "product-reviewer");
    assert.equal(st.briefs.design.by, "design-reviewer");
    assert.equal(st.mail.at(-1).kind, "implement");
    assert.throws(() => requireHostWalks(st));
    assert.equal((await git("branch", "--show-current")).trim(), "winter");
  },
);
test("UI 验收绑定实际产品身份且不能用消失或点按钮本身代替结果", () => {
  const item = (steps) => ({
    criterion: "C1",
    input: JSON.stringify({ entry: "ui", steps }),
    evidence: "observe after opening",
  });
  const valid = iosCase(
    { id: "ui", kind: "ios-ui" },
    item([
      { action: "tap", target: "open" },
      { action: "expectLabel", target: "title", value: "Journal" },
    ]),
  );
  const swift = suite([valid], 0, "org.example.journal");
  assert.match(
    swift,
    /XCUIApplication\(bundleIdentifier: "org.example.journal"\)/,
  );
  assert.ok(!swift.includes("-eve-reset"));
  assert.throws(
    () =>
      iosCase(
        { id: "ui" },
        item([
          { action: "tap", target: "open" },
          { action: "expectAbsent", target: "secret" },
        ]),
      ),
    /可见结果/,
  );
  assert.throws(
    () =>
      iosCase(
        { id: "ui" },
        item([
          { action: "tap", target: "open" },
          { action: "expectExists", target: "open" },
        ]),
      ),
    /真实操作/,
  );
});
test("界面走查必须对应两个不同岗位、同一版和同一份 QA 凭据；截图改变会失效", async () => {
  const verification = { passed: true, source: "candidate" },
    vote = (by) => ({
      by,
      source: "candidate",
      passed: true,
      proof: sha(JSON.stringify(verification)),
    });
  const s = {
    needsHostWalks: true,
    lead: "lead",
    writer: "eng",
    review: { by: "reviewer" },
    verification: { ...verification, by: "qa" },
    candidate: { source: "candidate" },
    walkers: { design: "d", product: "p" },
  };
  s.hostWalks = { product: vote("p"), design: vote("d") };
  assert.throws(() => requireHostWalks(s));
  for (const v of Object.values(s.hostWalks))
    v.proof = sha(JSON.stringify(s.verification));
  requireHostWalks(s);
  s.hostWalks.design.by = "p";
  assert.throws(() => requireHostWalks(s));
  const folder = "ios-aB0123",
    path = join(tmp, folder);
  await mkdir(path);
  const image = Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      Buffer.alloc(64),
    ]),
    f = { file: folder + "/frame-1-2.png", hash: sha(image) };
  await writeFile(join(tmp, f.file), image);
  assert.deepEqual(await assertHostFrame(tmp, f), image);
  await writeFile(join(tmp, f.file), Buffer.alloc(80));
  await assert.rejects(assertHostFrame(tmp, f), /画面已改变/);
  await symlink(join(tmp, f.file), join(path, "frame-2-2.png"));
  await assert.rejects(
    assertHostFrame(tmp, { ...f, file: folder + "/frame-2-2.png" }),
    /不是本次/,
  );
});
