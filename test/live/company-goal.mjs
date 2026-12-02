// Opt-in: live local Maestro, isolated company, synthetic goals. Never posts to the user's work queue.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fork } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const variant = process.argv[2];
if (
  ![
    "module",
    "ios",
    "repository",
    "ios-repository",
    "ios-host-escalation",
  ].includes(variant)
)
  throw Error("Specify module, ios, repository or ios-repository");
if (process.argv[3] !== "worker") {
  await (await import("../../src/desk-settings.mjs")).loadSettings();
  const home = join(await mkdtemp(join(tmpdir(), "eve-staff-live-")), "runs");
  const child = fork(new URL(import.meta.url), [variant, "worker"], {
    env: { ...process.env, EVE_HOME: home },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  child.once("exit", (c) => {
    process.exitCode = c ?? 1;
  });
} else {
  const { deskServer } = await import("../../src/desk.mjs");
  const server = deskServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port;
  const api = async (path, data) => {
    const r = await fetch(
      url + "/api/" + path,
      data
        ? {
            method: "POST",
            headers: {
              origin: url,
              "x-eve-desk": "1",
              ...(data instanceof FormData
                ? {}
                : { "content-type": "application/json" }),
            },
            body: data instanceof FormData ? data : JSON.stringify(data),
          }
        : {},
    );
    const v = await r.json();
    if (!r.ok) throw Error(v.error);
    return v;
  };
  try {
    let fixture, preserved;
    const escalate = variant === "ios-host-escalation";
    const nativeHost = variant === "ios-repository" || escalate;
    if (variant === "repository" || nativeHost) {
      fixture = await (
        await import(
          nativeHost
            ? "../fixtures/ios-repository.mjs"
            : "../fixtures/repository.mjs"
        )
      ).makeFixture(dirname(process.env.EVE_HOME));
      const registration = nativeHost
        ? await api("repositories/inspect", { dir: fixture.dir })
        : { ...fixture.profile, checks: [fixture.entry] };
      await api("repositories", registration);
      fixture.profile.id = registration.id;
      preserved = await Promise.all(
        [".git/index", "notes.txt", "scratch.txt"].map((f) => fixture.get(f)),
      );
    }
    const goal = escalate
      ? "这个现有 iPhone 项目的成功条件是：必须从已登录用户的真实服务端对话历史生成个人总结，并证明正式商店上架。不接受离线样本或模拟器作为这两个条件的替代。"
      : fixture
        ? fixture.goal.replace(
            "全部四个登记场景",
            "正常、空目标、私有视图及不存在的卡片四种情况；QA 自行选数据、制定预期",
          )
        : variant === "module"
          ? "交付一个同步 JS 纯函数统计圣诞贺卡回流。输入是事件数组；记录格式 {kind, visitor}，kind 可为 open、return 或其他。visitor 只认非空字符串，以原字符串为同一人的标识。输出仅 {opens, returns} 两个整数，opens 是打开过的去重人数，returns 只数先打开、再回来的去重人数；先回来后打开不算，除非之后又回来。无效条目忽略，非数组视为空。不能输出访客标识，不要把打开算成回流。"
          : "交付演练：请做一个全新的离线 iPhone App 来练习一个词。打开只显示 Apple 和「看答案」按钮，不显示苹果。点按钮后保留 Apple、显示苹果；按钮变为「再练一次」，点击恢复开头。仅验收模拟器中的真实交互，不需要真机、网络、上架；不能用文稿或纯函数交付。不要额外加功能。";
    const originalFile = escalate ? await fixture.get("Journal.swift") : null;
    const form = new FormData();
    if (fixture) {
      form.set("goal", goal);
      form.set("repository", fixture.profile.id);
    }
    const { id } = await api(
      "missions",
      fixture
        ? form
        : variant === "ios"
          ? { goal, purpose: "trial" }
          : { goal },
    );
    console.log(JSON.stringify({ id, home: process.env.EVE_HOME, url }));
    let last = "";
    for (;;) {
      await delay(2000);
      const s = await api("missions/" + id),
        p = s.native;
      const signature = [
        s.phase,
        s.turns,
        p?.phase,
        p?.attempt,
        p?.automation?.status,
      ].join("/");
      if (signature !== last) {
        console.log(
          signature,
          s.history.at(-1)?.type || "",
          s.question || p?.reason || p?.error || "",
        );
        last = signature;
      }
      if (
        ["ceo", "drafted", "delivered"].includes(s.phase) ||
        (p &&
          (["blocked", "product_hold", "ready"].includes(p.phase) ||
            p.automation?.status === "paused") &&
          !p.busy &&
          p.automation?.status !== "active")
      ) {
        console.log(
          "RESULT",
          JSON.stringify({
            phase: s.phase,
            native: p?.phase,
            assigned: s.staffing?.assignments,
            checks: s.verification?.checks?.length,
            digest: s.result?.source,
            verified: s.resultValid,
          }),
        );
        if (fixture) {
          const assert = (await import("node:assert/strict")).default;
          if (escalate) {
            assert.equal(s.phase, "ceo");
            assert.ok(s.question?.length);
            assert.ok(!s.result && !s.candidate);
            assert.deepEqual(await fixture.get("Journal.swift"), originalFile);
            assert.deepEqual(await fixture.get(".git/index"), preserved[0]);
            await writeFile(
              join(dirname(process.env.EVE_HOME), "scope.json"),
              JSON.stringify(
                {
                  id: s.id,
                  goal,
                  phase: s.phase,
                  question: s.question,
                  history: s.history,
                  delivery: s.delivery,
                  candidate: s.candidate || null,
                },
                null,
                2,
              ),
            );
            break;
          }
          assert.equal(s.phase, "delivered", s.question || s.phase);
          assert.equal(s.resultValid, true);
          assert.equal(s.verification.passed, true);
          const originalHead = s.repository.head;
          assert.equal(
            (await fixture.git("rev-parse", "HEAD")).trim(),
            originalHead,
          );
          assert.equal(
            (await fixture.git("branch", "--show-current")).trim(),
            "winter",
          );
          const paths = [".git/index", "notes.txt", "scratch.txt"];
          for (const [i, f] of paths.entries())
            assert.deepEqual(await fixture.get(f), preserved[i]);
          if (!nativeHost)
            for (const c of fixture.profile.checks)
              assert.equal(await fixture.run(...c.args.slice(1)), c.stdout);
          const { sha } = await import("../../src/files.mjs");
          const artifact = await fetch(url + s.delivery.artifact);
          assert.equal(artifact.status, 200);
          assert.equal(
            sha(Buffer.from(await artifact.arrayBuffer())),
            s.result.source,
          );
          assert.equal(
            new Set(s.history.map((t) => t.pid)).size,
            nativeHost ? 6 : 4,
          );
          let lessons;
          if (nativeHost) {
            assert.equal(s.briefs?.product?.by, s.walkers.product);
            assert.equal(s.briefs?.design?.by, s.walkers.design);
            const proposal = s.history.findIndex((t) => t.type === "propose");
            assert.equal(
              s.history.slice(0, proposal).filter((t) => t.type === "brief")
                .length,
              2,
            );
            lessons = await Promise.all(
              s.members.map(async (id) => {
                const b = await api("bots/" + id),
                  m = b.memory.find((m) => m.project === s.id);
                assert.equal(m?.learnedFrom?.source, s.result.source);
                return { id, method: m.method, learnedFrom: m.learnedFrom };
              }),
            );
            assert.equal(
              s.hostWalks.product.passed && s.hostWalks.design.passed,
              true,
            );
            assert.ok(
              s.verification.checks.every(
                (t) => t.frames.length && t.bundleId === fixture.entry.bundleId,
              ),
            );
            assert.ok(
              s.verification.baseline.some(
                (t) => !t.passed && t.error.includes("XCTAssert"),
              ),
            );
            assert.notEqual(
              s.verification.baseline[0].installHash,
              s.verification.checks[0].installHash,
            );
            const first = s.verification.checks[0].frames[0],
              file = await fetch(
                url + "/api/missions/" + s.id + "/frames/" + first.hash,
              );
            assert.equal(file.status, 200);
            assert.equal(
              sha(Buffer.from(await file.arrayBuffer())),
              first.hash,
            );
          }
          const proof = {
            mission: s.id,
            repository: s.repository,
            team: s.members,
            turns: s.history.map(({ from, pid, type, model, effort }) => ({
              from,
              pid,
              type,
              model,
              effort,
            })),
            verification: s.verification,
            ...(nativeHost
              ? { briefs: s.briefs, walks: s.hostWalks, lessons }
              : {}),
            artifact: s.result.source,
            unchanged: [...paths, "branch", "HEAD"],
            actualDiff: await fixture.git(
              "diff",
              "--",
              nativeHost ? "Journal.swift" : "card.cjs",
            ),
          };
          await writeFile(
            join(dirname(process.env.EVE_HOME), "proof.json"),
            JSON.stringify(proof, null, 2) + "\n",
          );
          console.log(
            "Verified: role separation, host result, index bytes, unrelated files, branch, HEAD and downloaded artifact.",
          );
        }
        break;
      }
    }
  } finally {
    await new Promise((r) => server.close(r));
    if (process.connected) process.disconnect();
  }
}
