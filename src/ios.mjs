import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, readdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, unzipSync } from "fflate";
import { save, sha } from "./files.mjs";
import { renderArt } from "./art.mjs";
const exec = promisify(execFile);
export async function command(tool, args, opts = {}) {
  const r = await exec(tool, args, {
    maxBuffer: 32 * 1024 * 1024,
    timeout: 900000,
    ...opts,
  });
  return r.stdout;
}
const template = fileURLToPath(new URL("../ios-template/", import.meta.url));
async function readTree(dir, prefix = "") {
  const out = {};
  for (const e of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const path = prefix + e.name;
    if (
      e.name.startsWith(".") ||
      ["xcuserdata", "project.xcworkspace"].includes(e.name)
    )
      continue;
    if (e.isDirectory()) Object.assign(out, await readTree(dir, path + "/"));
    else if (e.isFile()) out[path] = await readFile(join(dir, path));
  }
  return out;
}
export function validIdentity({ bundleId, version, buildNumber }) {
  if (
    !/^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/.test(bundleId) ||
    !/^\d+(\.\d+){0,2}$/.test(version) ||
    !/^[1-9]\d{0,8}$/.test(buildNumber)
  )
    throw Error("需要有效的 Bundle ID、版本号和正整数构建号");
}
const literal = (s) =>
  '"' +
  [...s]
    .map((c) =>
      c === '"' || c === "\\"
        ? "\\" + c
        : c.codePointAt(0) < 32
          ? "\\u{" + c.codePointAt(0).toString(16) + "}"
          : c,
    )
    .join("") +
  '"';
export async function treeDigest(dir) {
  const files = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    if (!entry.isDirectory() && !entry.isFile())
      throw Error("不支持的候选文件类型");
    const p = join(dir, entry.name);
    files.push([
      entry.name,
      entry.isDirectory() ? await treeDigest(p) : sha(await readFile(p)),
    ]);
  }
  return sha(JSON.stringify(files));
}
export function checkpoints(steps) {
  return steps.flatMap((s, i) =>
    s.action.startsWith("expect") && !steps[i + 1]?.action.startsWith("expect")
      ? [i + 1]
      : [],
  );
}
export function suite(criteria, journeysFrom = Infinity, hostBundleId = null) {
  function line(s) {
    const e = "el(" + literal(s.target) + ")",
      v = literal(s.value);
    switch (s.action) {
      case "tap":
        return e + ".tap()";
      case "type":
        return "replaceText(" + e + ", " + v + ")";
      case "swipeUp":
      case "swipeDown":
      case "swipeLeft":
      case "swipeRight":
        return (s.target ? e : "app") + "." + s.action + "()";
      case "expectKeyboardHidden":
        return "XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))";
      case "relaunch":
        return hostBundleId
          ? "app.terminate(); app.launch()"
          : 'app.terminate(); app.launchArguments = ["-eve-deny-shortcuts"]; app.launch()';
      case "expectLabel":
        return (
          "XCTAssertTrue(" +
          e +
          ".waitForExistence(timeout: 5)); XCTAssertEqual(" +
          e +
          ".label, " +
          v +
          ")"
        );
      case "expectValue":
        return (
          "XCTAssertTrue(" +
          e +
          ".waitForExistence(timeout: 5)); XCTAssertEqual(" +
          e +
          ".value as? String, " +
          v +
          ")"
        );
      case "expectExists":
        return "XCTAssertTrue(" + e + ".waitForExistence(timeout: 5))";
      case "expectDisabled":
        return (
          "XCTAssertTrue(" +
          e +
          ".waitForExistence(timeout: 5)); XCTAssertFalse(" +
          e +
          ".isEnabled)"
        );
      case "expectAbsent":
        return "XCTAssertFalse(" + e + ".exists)";
      default:
        throw Error("未知 iOS 操作：" + s.action);
    }
  }
  return (
    "import XCTest\nfinal class AcceptanceTests: XCTestCase {\n" +
    criteria
      .map((c, i) =>
        [
          "  @MainActor func testCase" + (i + 1) + "() {",
          "    continueAfterFailure = false",
          hostBundleId
            ? "    let app = XCUIApplication(bundleIdentifier: " +
              literal(hostBundleId) +
              ")"
            : "    let app = XCUIApplication()",
          hostBundleId
            ? "    app.launch(); XCTAssertEqual(app.state, .runningForeground)"
            : '    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()',
          "    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }",
          "    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }",
          ...c.steps.flatMap((s, j) => {
            const code = ["    " + line(s)];
            if (i >= journeysFrom && checkpoints(c.steps).includes(j + 1)) {
              const name = "frame-" + (i + 1) + "-" + (j + 1);
              code.push(
                '    do { let f = XCTAttachment(screenshot: app.screenshot()); f.name = "' +
                  name +
                  '"; f.lifetime = .keepAlways; add(f) }',
              );
            }
            return code;
          }),
          '    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-' +
            (i + 1) +
            '"; shot.lifetime = .keepAlways; add(shot)',
          "  }",
        ].join("\n"),
      )
      .join("\n") +
    "\n}\n"
  );
}
export async function makeSource(s) {
  validIdentity(s.identity);
  const files = await readTree(template);
  if (s.design?.art) {
    for (const [name, bytes] of Object.entries(renderArt(s.design.art)))
      files["Product/Assets.xcassets/" + name] = bytes;
  }
  const pbx = "Product.xcodeproj/project.pbxproj";
  files[pbx] = Buffer.from(
    files[pbx]
      .toString()
      .replaceAll("com.example.eve.product", s.identity.bundleId)
      .replaceAll(
        "MARKETING_VERSION = 1.0;",
        "MARKETING_VERSION = " + s.identity.version + ";",
      )
      .replaceAll(
        "CURRENT_PROJECT_VERSION = 1;",
        "CURRENT_PROJECT_VERSION = " + s.identity.buildNumber + ";",
      ),
  );
  files["Product/Info.plist"] = Buffer.from(
    files["Product/Info.plist"]
      .toString()
      .replace("EVE_PRODUCT_TITLE", () =>
        (s.identity.displayName || s.spec.title)
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;"),
      ),
  );
  files["Product/ProductView.swift"] = Buffer.from(s.ui.swift);
  files["Product/ProductModel.swift"] = Buffer.from(s.core.swift);
  files["Acceptance/AcceptanceTests.swift"] = Buffer.from(
    suite(
      [...s.acceptance.criteria, ...(s.walkPlan?.scenarios || [])],
      s.acceptance.criteria.length,
    ),
  );
  return zipSync(files, { mtime: new Date(2000, 0, 1) });
}
export async function extract(bytes, dir) {
  for (const [path, content] of Object.entries(unzipSync(bytes))) {
    if (
      path.startsWith("/") ||
      path.includes("\\") ||
      path.split("/").includes("..")
    )
      throw Error("无效源文件路径");
    await save(join(dir, path), content);
  }
}
export function selectSimulator(phones, pinned) {
  if (pinned) return phones.find((d) => d.udid === pinned);
  const dedicated = phones.filter((d) => /^EVE QA(?:\s|$)/.test(d.name));
  const pool = dedicated.length ? dedicated : phones;
  return (
    pool.find((d) => d.name.endsWith("Pro Max")) ||
    pool.find((d) => d.state === "Booted") ||
    pool[0]
  );
}
export async function simulator() {
  const data = JSON.parse(
    await command("xcrun", ["simctl", "list", "devices", "available", "-j"]),
  );
  const phones = Object.entries(data.devices)
    .filter(([k]) => k.includes(".iOS-"))
    .flatMap(([runtime, v]) => v.map((d) => ({ ...d, runtime })))
    .filter((x) => x.isAvailable && x.deviceTypeIdentifier?.includes("iPhone"));
  const selected = selectSimulator(phones, process.env.EVE_SIMULATOR_UDID);
  if (!selected)
    throw Error("没有可用 iPhone；安装模拟器或检查 EVE_SIMULATOR_UDID");
  return selected;
}
export function findShot(manifest, n, label, deviceId) {
  const row = manifest.find(
    (t) => t.testIdentifier === "AcceptanceTests/testCase" + n + "()",
  );
  const matches = row?.attachments.filter(
    (a) =>
      a.deviceId === deviceId &&
      (a.suggestedHumanReadableName?.startsWith(label + "_") ||
        a.suggestedHumanReadableName === label + ".png"),
  );
  if (
    matches?.length !== 1 ||
    !/^[a-zA-Z0-9_-]+[.]png$/.test(matches[0].exportedFileName) ||
    !Number.isFinite(matches[0].timestamp)
  )
    throw Error("缺少唯一的原始测试截图：" + label);
  return matches[0];
}
export async function inspect(s, dir, bytes) {
  const cases = [...s.acceptance.criteria, ...(s.walkPlan?.scenarios || [])];
  const device = await simulator();
  const attempt = await mkdtemp(join(dir, "test-"));
  const result = join(attempt, "Acceptance.xcresult"),
    work = join(attempt, "project");
  await extract(bytes, work);
  const args = [
    "-project",
    join(work, "Product.xcodeproj"),
    "-scheme",
    "Product",
    "-configuration",
    "Debug",
    "-destination",
    "platform=iOS Simulator,id=" + device.udid,
    "-parallel-testing-enabled",
    "NO",
    "-derivedDataPath",
    join(attempt, "derived"),
    "-resultBundlePath",
    result,
    "test",
  ];
  let failure = "";
  try {
    await command("xcrun", ["simctl", "bootstatus", device.udid, "-b"], {
      timeout: 180000,
    });
  } catch (e) {
    throw Object.assign(Error("模拟器未就绪：" + device.name), {
      cause: e,
      retryable: true,
    });
  }
  try {
    await command("xcodebuild", args);
  } catch (e) {
    failure = (e.stdout || "") + "\n" + (e.stderr || "");
    await save(join(attempt, "xcodebuild.log"), failure);
    const transient =
      /(?:SBMainWorkspace|FBSOpenApplicationServiceErrorDomain)[^\n]*\bBusy\b|timed out waiting for (?:the )?(?:simulator|device)|Failed to prepare device for development/i.test(
        failure,
      );
    if (
      transient ||
      !/error:|Test Case .*failed|test(s|ing) failed/i.test(failure) ||
      /Unable to find a destination|Failed to boot|Failed to prepare device|not enough disk space|timed out waiting for/i.test(
        failure,
      )
    )
      throw Object.assign(
        Error("Xcode 环境异常，项目可续跑：" + join(attempt, "xcodebuild.log")),
        { retryable: transient },
      );
  }
  let summary;
  try {
    summary = JSON.parse(
      await command("xcrun", [
        "xcresulttool",
        "get",
        "test-results",
        "summary",
        "--path",
        result,
      ]),
    );
  } catch (e) {
    if (!failure) throw e;
  }
  if (
    failure ||
    !summary ||
    summary.result !== "Passed" ||
    summary.passedTests !== cases.length ||
    summary.skippedTests ||
    summary.failedTests
  ) {
    // Swift line numbers alone are meaningless to the two authors: provide the actual failed step.
    const lines = (
      await readFile(join(work, "Acceptance/AcceptanceTests.swift"), "utf8")
    ).split("\n");
    const failingSteps = [
      ...new Set(
        Array.from(
          failure.matchAll(/AcceptanceTests\.swift:(\d+):(?:\d+:)? error:/g),
          (m) => {
            const n = Number(m[1]);
            return lines
              .slice(Math.max(0, n - 2), n)
              .map((l) => l.trim())
              .join(" → ");
          },
        ),
      ),
    ];
    const reason =
      [
        ...failingSteps,
        ...(summary?.testFailures || []).map(
          (x) => x.failureText || x.testName,
        ),
        ...failure
          .split("\n")
          .filter((l) => l.includes("error:"))
          .slice(-10),
      ].join("\n") ||
      failure.slice(-1200) ||
      "验收数不匹配";
    return { passed: false, reason, result, device: device.name };
  }
  const shots = join(attempt, "screenshots");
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
  const manifest = JSON.parse(
    await readFile(join(shots, "manifest.json"), "utf8"),
  );
  const checks = [];
  const instrumented = Buffer.from(
    unzipSync(bytes)["Acceptance/AcceptanceTests.swift"],
  ).includes(Buffer.from('f.name = "frame-'));
  for (const [i, c] of cases.entries()) {
    const get = async (label) => {
      const a = findShot(manifest, i + 1, label, device.udid);
      const screenshot = label + ".png",
        bytes = await readFile(join(shots, a.exportedFileName));
      await save(join(dir, screenshot), bytes);
      return { screenshot, imageHash: sha(bytes), timestamp: a.timestamp };
    };
    const { screenshot, imageHash } = await get("case-" + (i + 1));
    const frames = [];
    if (instrumented && i >= s.acceptance.criteria.length)
      for (const step of checkpoints(c.steps))
        frames.push({ step, ...(await get("frame-" + (i + 1) + "-" + step)) });
    checks.push({
      id: c.id,
      requirement: c.requirement,
      passed: true,
      screenshot,
      imageHash,
      ...(frames.length ? { frames } : {}),
    });
  }
  await save(join(dir, "tested-source.zip"), bytes);
  const files = unzipSync(bytes);
  // Model workers cannot open a filesystem path: supply the actual configuration of the tested archive.
  const projectSources = Object.fromEntries(
    [
      "Product.xcodeproj/project.pbxproj",
      "Product/App.swift",
      "Product/Info.plist",
      "Product/PrivacyInfo.xcprivacy",
    ]
      .filter((f) => files[f])
      .map((f) => [f, Buffer.from(files[f]).toString("utf8")]),
  );
  return {
    passed: true,
    checks: checks.slice(0, s.acceptance.criteria.length),
    executor: "xcodebuild-xcuitest",
    scenarios: checks.slice(s.acceptance.criteria.length),
    result,
    device: device.name,
    appHash: await treeDigest(
      join(attempt, "derived/Build/Products/Debug-iphonesimulator/Product.app"),
    ),
    deviceId: device.udid,
    runtime: device.runtime,
    sourceHash: sha(bytes),
    projectEvidence: {
      files: Object.keys(files).sort(),
      projectSources,
      testSummary: summary.result,
      passedTests: summary.passedTests,
    },
    project: work,
  };
}
