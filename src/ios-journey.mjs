import { cp, mkdir, readFile, readdir, rm, mkdtemp } from "node:fs/promises";
import { join, dirname, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { unzipSync } from "fflate";
import {
  command,
  extract,
  suite,
  checkpoints,
  findShot,
  treeDigest,
} from "./ios.mjs";
import { save, json, sha } from "./files.mjs";

const resultSummary = async (path) =>
  JSON.parse(
    await command("xcrun", [
      "xcresulttool",
      "get",
      "test-results",
      "summary",
      "--path",
      path,
    ]),
  );
const sim = (...args) => command("xcrun", ["simctl", ...args]);
const appPath = "Build/Products/Debug-iphonesimulator/Product.app";
// Runs the originally tested .app, with a separate test runner and a disposable simulator.
// A failed assertion is not a successful evidence packet. No product file is edited.
export async function collectJourney(s, dir) {
  const bytes = await readFile(join(dir, "tested-source.zip")),
    source = sha(bytes),
    cases = s.walkPlan?.scenarios;
  if (
    !s.evidence?.passed ||
    s.evidence.sourceHash !== source ||
    !cases?.length ||
    s.evidence.executor !== "xcodebuild-xcuitest"
  )
    throw Error("缺少同版模拟器受测源码及 PM 场景");
  const heads = [s.pull.prs.ui.head, s.pull.prs.core.head],
    original = await resultSummary(s.evidence.result);
  const od = original.devicesAndConfigurations?.[0]?.device;
  if (
    original.result !== "Passed" ||
    od?.deviceId !== s.evidence.deviceId ||
    original.passedTests !== s.acceptance.criteria.length + cases.length
  )
    throw Error("原测试结果不匹配");
  const { devices } = JSON.parse(
    await sim("list", "devices", "available", "-j"),
  );
  const found = Object.entries(devices).find(([, v]) =>
    v.some((d) => d.udid === od.deviceId),
  );
  if (!found) throw Error("缺少原模拟器的运行系统");
  const [runtime, list] = found,
    type = list.find((d) => d.udid === od.deviceId).deviceTypeIdentifier;
  // If the service died mid-run, remove only its own disposable simulator. A completed receipt is reusable.
  const pending = join(dir, "journey-pending.json");
  let old;
  try {
    old = await json(pending);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (old) {
    if (
      !/^journey-[A-Za-z0-9]{6}$/.test(old.folder) ||
      !/^EVE evidence [a-f0-9-]{36}$/.test(old.name)
    )
      throw Error("补测恢复标记无效");
    for (const d of Object.values(devices).flat())
      if (d.name === old.name) await sim("delete", d.udid);
    let receipt;
    try {
      receipt = await json(join(dir, old.folder, "receipt.json"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (
      receipt &&
      receipt.source === source &&
      receipt.planHash === sha(JSON.stringify(cases)) &&
      JSON.stringify(receipt.heads) === JSON.stringify(heads)
    )
      return receipt;
  }
  const folder = await mkdtemp(join(dir, "journey-")),
    work = join(folder, "runner"),
    derived = join(folder, "derived");
  const oldApp = join(dirname(s.evidence.result), "derived", appPath),
    appHash = await treeDigest(oldApp);
  if (s.evidence.appHash && appHash !== s.evidence.appHash)
    throw Error("原受测 App 已改变");
  for (const [name, data] of Object.entries(unzipSync(bytes)))
    if (sha(await readFile(join(s.evidence.project, name))) !== sha(data))
      throw Error("原测试工程与受测源码不一致：" + name);
  for (const pr of Object.values(s.pull.prs)) {
    const reviewed = await command("git", ["show", pr.head + ":" + pr.file], {
      cwd: s.pull.repo,
      encoding: "buffer",
    });
    if (
      sha(reviewed) !== sha(await readFile(join(s.evidence.project, pr.file)))
    )
      throw Error("PR 与受测源码不一致：" + pr.file);
  }
  await extract(bytes, work);
  const testSource = suite(cases, 0);
  await save(join(work, "Acceptance/AcceptanceTests.swift"), testSource);
  const xcode = (...args) => command("xcodebuild", args);
  const name = "EVE evidence " + randomUUID();
  await save(pending, { name, folder: basename(folder) });
  const device = (await sim("create", name, type, runtime)).trim();
  const profiles = [];
  try {
    await sim("bootstatus", device, "-b");
    const dest = "platform=iOS Simulator,id=" + device;
    await xcode(
      "-project",
      join(work, "Product.xcodeproj"),
      "-scheme",
      "Product",
      "-configuration",
      "Debug",
      "-destination",
      dest,
      "-derivedDataPath",
      derived,
      "-parallel-testing-enabled",
      "NO",
      "build-for-testing",
    );
    const product = join(derived, appPath);
    await rm(product, { recursive: true });
    await cp(oldApp, product, { recursive: true });
    if ((await treeDigest(product)) !== appHash)
      throw Error("测试 runner 安装的 App 不是原候选");
    const products = join(derived, "Build/Products"),
      plans = (await readdir(products)).filter((n) => n.endsWith(".xctestrun"));
    if (plans.length !== 1) throw Error("缺少唯一 XCUITest 测试计划");
    for (const [k, size] of [
      "large",
      "accessibility-extra-extra-extra-large",
    ].entries()) {
      await sim("ui", device, "content_size", size);
      if ((await sim("ui", device, "content_size")).trim() !== size)
        throw Error("系统字号未生效");
      const result = join(folder, "profile-" + k + ".xcresult"),
        shots = join(folder, "shots-" + k);
      try {
        await xcode(
          "-xctestrun",
          join(products, plans[0]),
          "-destination",
          dest,
          "-parallel-testing-enabled",
          "NO",
          "-resultBundlePath",
          result,
          "test-without-building",
        );
      } catch (e) {
        const summary = await resultSummary(result).catch(() => null);
        const failures = summary?.testFailures?.filter((f) =>
          /XCTAssert|Failed to tap|Failed to swipe/i.test(f.failureText || ""),
        );
        if (failures?.length)
          throw Object.assign(
            Error(
              "同版补测断言未达成（" +
                size +
                "）：" +
                failures
                  .map((f) => f.testName + " " + f.failureText)
                  .join("；"),
            ),
            { candidateFailure: true },
          );
        throw Error("补测环境未完成测试，查看 " + result, { cause: e });
      }
      const summary = await resultSummary(result),
        d = summary.devicesAndConfigurations?.[0]?.device;
      if (
        summary.result !== "Passed" ||
        summary.passedTests !== cases.length ||
        summary.skippedTests ||
        d?.deviceId !== device ||
        d.osBuildNumber !== od.osBuildNumber
      )
        throw Error("补测运行记录与候选系统不匹配");
      const installed = (
        await sim("get_app_container", device, s.identity.bundleId, "app")
      ).trim();
      // CoreSimulator can add its own bundle metadata during installation. Verify the executable code byte-for-byte.
      for (const name of (await readdir(oldApp)).filter(
        (n) => n === "Product" || n.endsWith(".dylib"),
      ))
        if (
          sha(await readFile(join(installed, name))) !==
          sha(await readFile(join(oldApp, name)))
        )
          throw Error("实际运行代码与原候选不一致");
      await mkdir(shots);
      await command("xcrun", [
        "xcresulttool",
        "export",
        "attachments",
        "--path",
        result,
        "--output-path",
        shots,
        "--filter",
        "*.png",
      ]);
      const manifest = await json(join(shots, "manifest.json")),
        journeys = [];
      for (const [i, c] of cases.entries()) {
        const frames = [];
        for (const step of checkpoints(c.steps)) {
          const a = findShot(
              manifest,
              i + 1,
              "frame-" + (i + 1) + "-" + step,
              device,
            ),
            data = await readFile(join(shots, a.exportedFileName));
          const name = "p" + k + "-case-" + (i + 1) + "-step-" + step + ".png";
          await save(join(folder, name), data);
          frames.push({
            step,
            timestamp: a.timestamp,
            screenshot: basename(folder) + "/" + name,
            imageHash: sha(data),
          });
        }
        journeys.push({ id: c.id, frames });
      }
      profiles.push({
        size,
        result: basename(result),
        device: d,
        startedAt: summary.startTime,
        finishedAt: summary.finishTime,
        journeys,
      });
    }
  } finally {
    await sim("delete", device);
  }
  const receipt = {
    folder: basename(folder),
    source,
    heads,
    appHash,
    runnerHash: sha(testSource),
    planHash: sha(JSON.stringify(cases)),
    originalDevice: od,
    originalResult: s.evidence.result,
    profiles,
    voiceOver: "unobserved",
  };
  await save(join(folder, "receipt.json"), receipt);
  return receipt;
}
