import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeFixture } from "./fixtures/repository.mjs";
const tmp = await mkdtemp(join(tmpdir(), "eve-host-test-"));
process.env.EVE_HOME = join(tmp, "runs");
const {
  registerRepository,
  bindRepository,
  hostVerification,
  hostCurrent,
  renderEdits,
} = await import("../src/repository.mjs");
after(() => rm(tmp, { recursive: true, force: true }));
test(
  "原仓库通过独立入口验收；旧版、冲突、暂存、链接和回执重放均有边界",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const { profile, dir, git, get, put, run } = await makeFixture(tmp);
    const index = await get(".git/index"),
      before = await get("card.cjs");
    await registerRepository(profile);
    const h = await bindRepository(profile.id),
      s = { id: "fixture", criteria: [{ id: "C1" }] },
      items = profile.checks.map((c) => ({
        criterion: "C1",
        input: c.id,
        evidence: c.description,
      }));
    const patch = (after, file = "card.cjs") =>
      JSON.stringify({
        edits: [{ file, before: "return {greeting:card.greeting};", after }],
      });
    const good = patch(
        "return card.goal ? {greeting:card.greeting,goal:card.goal} : {greeting:card.greeting};",
      ),
      wrong = patch("return card;");
    assert.throws(() => renderEdits(h, patch("return card;", "../card.cjs")));
    assert.throws(() => renderEdits(h, patch("return card;", "post.cjs")));
    await assert.rejects(hostVerification(s, h, good, items.slice(1)), /覆盖/);
    const failed = await hostVerification(s, h, wrong, items);
    assert.equal(failed.passed, false);
    assert.deepEqual(await get("card.cjs"), before);
    assert.match(
      failed.checks.find((c) => c.id === "public-goal").actual || "",
      /privateQuestion/,
      JSON.stringify(failed.checks[0]),
    );
    const passed = await hostVerification(s, h, good, items);
    assert.equal(passed.passed, true, JSON.stringify(passed.checks));
    assert.deepEqual(
      passed.baseline.filter((c) => !c.passed).map((c) => c.id),
      ["public-goal"],
    );
    assert.deepEqual(await hostVerification(s, h, good, items), passed);
    await hostCurrent(h, good);
    assert.equal(await run("share", "normal"), profile.checks[0].stdout);
    assert.deepEqual(await get(".git/index"), index);
    assert.equal(
      String(await get("notes.txt")),
      "user staged notes\nmore unstaged\n",
    );
    assert.equal(String(await get("scratch.txt")), "untracked personal work\n");
    await git("switch", "-qc", "other");
    await assert.rejects(hostCurrent(h, good), /分支/);
    await git("switch", "-q", "winter");
    await put("card.cjs", "user edited\n");
    await assert.rejects(hostVerification(s, h, good, items), /文件内容/);
    assert.equal(String(await get("card.cjs")), "user edited\n");
    await assert.rejects(bindRepository(profile.id), /未提交/);
    await git("add", "card.cjs");
    await assert.rejects(bindRepository(profile.id), /暂存/);
    await unlink(join(dir, "card.cjs"));
    await symlink("notes.txt", join(dir, "card.cjs"));
    await assert.rejects(bindRepository(profile.id), /符号链接/);
  },
);

test(
  "QA 进程中途退出：恢复原测试意图和签核候选，不重新问模型或覆盖用户的暂存区",
  { skip: process.platform !== "darwin" },
  async () => {
    const { spawn } = await import("node:child_process"),
      { once } = await import("node:events"),
      { setTimeout: delay } = await import("node:timers/promises");
    const o = await import("../src/bot-office.mjs"),
      { applyTurn } = await import("../src/bot-turn.mjs"),
      { botStep } = await import("../src/bot-worker.mjs");
    const { profile, entry, get, put, goal, git, run } = await makeFixture(
      await mkdtemp(join(tmp, "recovery-")),
    );
    const source = String(await get("post.cjs"));
    await put(
      "post.cjs",
      source.replace(
        "console.log(",
        "if (view==='share' && format(view,cards.normal).goal) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,500);\nconsole.log(",
      ),
    );
    await git(
      "commit",
      "-qm",
      "Make the real acceptance run observable",
      "--",
      "post.cjs",
    );
    const index = await get(".git/index");
    await registerRepository({
      ...profile,
      id: "recover-winter",
      checks: [entry],
    });
    await o.seedTeam();
    await assert.rejects(
      o.createMission({ goal, repository: "recover-winter", format: "draft" }),
      /不能替换/,
    );
    const s = await o.createMission({
      goal,
      repository: "recover-winter",
      lead: "lead",
      members: ["engineer-a", "engineer-b", "qa"],
    });
    const turn = async (who, action, to, content = "", items = []) => {
      const st = await o.readMission(s.id),
        m = st.mail.find((x) => x.to === who && x.status === "queued");
      return applyTurn(
        s.id,
        await o.readBot(who),
        m,
        { action, to, text: "test handoff", content, items },
        { model: "fixture", effort: "test", pid: process.pid },
      );
    };
    await turn("lead", "plan", "engineer-a", "", [
      { evidence: "public postcard" },
    ]);
    const content = JSON.stringify({
      edits: [
        {
          file: "card.cjs",
          before: "return {greeting:card.greeting};",
          after:
            "return card.goal ? {greeting:card.greeting,goal:card.goal} : {greeting:card.greeting};",
        },
      ],
    });
    await turn("engineer-a", "propose", "engineer-b", content);
    await turn("engineer-b", "pass_review", "qa");
    const checks = profile.checks.map((c) => ({
      criterion: "C1",
      input: JSON.stringify({ entry: "postcard", args: c.args.slice(1) }),
      expected: c.stdout.trim(),
      evidence: c.description,
    }));
    const script =
      "import {applyTurn} from './src/bot-turn.mjs';import {readBot,readMission} from './src/bot-office.mjs';const s=await readMission(process.argv[1]);await applyTurn(s.id,await readBot('qa'),s.mail.at(-1),{action:'verify',to:'',text:'QA original',content:'',items:JSON.parse(process.argv[2])},{model:'fixture',effort:'test',pid:process.pid});";
    const worker = spawn(
      process.execPath,
      ["--input-type=module", "-e", script, s.id, JSON.stringify(checks)],
      { stdio: "ignore" },
    );
    const gone = once(worker, "exit");
    try {
      let seen = false;
      for (let i = 0; i < 200 && worker.exitCode === null; i++) {
        if (String(await get("card.cjs")).includes("return card.goal")) {
          seen = true;
          break;
        }
        await delay(15);
      }
      assert.equal(seen, true);
    } finally {
      worker.kill("SIGKILL");
      await gone;
    }
    assert.equal((await o.readMission(s.id)).candidate.stage, "verify");
    await botStep("qa", () => assert.fail("同一份 QA 工单不能重新请求模型"));
    const recovered = await o.readMission(s.id);
    assert.equal(recovered.history.at(-1).recovered, true);
    assert.equal(recovered.verification.checks.length, 4);
    assert.equal(recovered.verification.passed, true);
    await turn("lead", "finish", "");
    assert.equal(await o.resultValid(await o.readMission(s.id)), true);
    assert.deepEqual(await get(".git/index"), index);
    assert.equal(await run("share", "normal"), profile.checks[0].stdout);
    await put("card.cjs", "changed after sign-off");
    assert.equal(await o.resultValid(await o.readMission(s.id)), false);
  },
);
