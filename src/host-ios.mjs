// Build the operator's actual checkout; the separate, app-less UI runner only knows a bundle ID and declarative steps.
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
} from "node:fs/promises";
import {
  basename,
  dirname,
  join,
  relative,
  resolve,
  isAbsolute,
} from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  checkpoints,
  command,
  findShot,
  simulator,
  suite,
  treeDigest,
  validIdentity,
} from "./ios.mjs";
import { validate } from "./roles.mjs";
import { json, save, sha } from "./files.mjs";
const requireThat = (p, msg) => {
  if (!p) throw Error(msg);
};
const runnerProject = fileURLToPath(
  new URL("../ios-host-qa/EVEHostQA.xcodeproj", import.meta.url),
);
function xcode(tool, args, cwd) {
  return command("/usr/bin/" + tool, args, {
    cwd,
    env: {
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      HOME: process.env.HOME,
      USER: process.env.USER,
      LANG: "en_US.UTF-8",
      ...(process.env.DEVELOPER_DIR
        ? { DEVELOPER_DIR: process.env.DEVELOPER_DIR }
        : {}),
    },
    timeout: 420000,
  });
}
const sim = (...args) => xcode("xcrun", ["simctl", ...args]);
const result = (...args) => xcode("xcrun", ["xcresulttool", ...args]);
export function iosProfile(p) {
  const c = p.checks.find((c) => c.kind === "ios-ui");
  if (!c) return null;
  requireThat(
    p.checks.length === 1 &&
      /^[A-Za-z0-9_][\w.-]*(\/[A-Za-z0-9_][\w.-]*)*\.xcodeproj$/.test(
        c.project,
      ) &&
      /^[A-Za-z0-9_][\w .-]{0,80}$/.test(c.scheme) &&
      /^[A-Za-z0-9_][\w .-]{0,80}\.app$/.test(c.product),
    "需登记原 Xcode 工程、共享 scheme、产品 .app",
  );
  requireThat(
    ![c.program, c.args, c.parameters, c.stdout].some((v) => v !== undefined),
    "iOS UI 入口不接受外部程序或参数",
  );
  validIdentity({ bundleId: c.bundleId, version: "1.0", buildNumber: "1" });
  requireThat(
    c.bundleId !== "org.eve.harness.hostqa" &&
      !c.bundleId.startsWith("com.apple."),
    "无效的宿主 App 身份",
  );
  requireThat(
    p.write.every(
      (f) =>
        /\.(?:swift|m|mm|h|html|css|js|json|strings)$/i.test(f) &&
        !f.includes(".xcodeproj/") &&
        !/^(?:Package\.swift|Package\.resolved)$/i.test(basename(f)),
    ),
    "只允许改产品源码或资源，不允许改构建规则、scheme 或测试 runner",
  );
  return c;
}
export function iosCase(c, i) {
  const parsed = JSON.parse(i.input);
  requireThat(
    parsed.entry === c.id &&
      Array.isArray(parsed.steps) &&
      parsed.steps.length > 0 &&
      parsed.steps.length <= 24,
    "QA 需提供 {entry,steps:[{action,target,value}]}",
  );
  const steps = parsed.steps.map((s) => ({
    action: s.action,
    target: s.target ?? "",
    value: s.value ?? "",
  }));
  requireThat(
    steps.every(
      (s) =>
        typeof s.target === "string" &&
        s.target.length <= 160 &&
        typeof s.value === "string" &&
        s.value.length <= 500,
    ) &&
      steps.some((s) =>
        [
          "expectLabel",
          "expectValue",
          "expectExists",
          "expectDisabled",
        ].includes(s.action),
      ),
    "界面场景需要可见结果，不能只断言内容不存在",
  );
  validate(
    "planWalk",
    { scenarios: [{ id: i.criterion, requirement: i.evidence, steps }] },
    { localGoals: [{ id: i.criterion }] },
  );
  return {
    id: c.id,
    kind: c.kind,
    steps,
    criterion: i.criterion,
    reason: i.evidence,
  };
}
// Every local file or synchronized group named by the Xcode graph must be in the pinned inputs.
async function graphInputs(p, c) {
  requireThat(
    (await realpath(join(p.dir, c.project, "project.pbxproj"))) ===
      join(p.dir, c.project, "project.pbxproj"),
    "Xcode 工程不是原目录内的文件",
  );
  const graph = JSON.parse(
    await xcode("plutil", [
      "-convert",
      "json",
      "-o",
      "-",
      join(p.dir, c.project, "project.pbxproj"),
    ]),
  );
  const projectDir = dirname(join(p.dir, c.project));
  const refs = {},
    inputs = new Set();
  function covered(path) {
    const rel = relative(p.dir, path);
    requireThat(
      rel && rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel),
      "Xcode 引用了仓库外的文件",
    );
    inputs.add(rel);
    return rel;
  }
  const seen = new Set();
  function visit(id, parent) {
    if (seen.has(id)) return;
    seen.add(id);
    const o = graph.objects[id];
    requireThat(o, "Xcode 工程引用缺失");
    if (
      ["SDKROOT", "DEVELOPER_DIR", "BUILT_PRODUCTS_DIR"].includes(o.sourceTree)
    )
      return;
    requireThat(
      !o.sourceTree || ["<group>", "SOURCE_ROOT"].includes(o.sourceTree),
      "不支持外部 Xcode 文件引用",
    );
    const here = resolve(
      o.sourceTree === "SOURCE_ROOT" ? projectDir : parent,
      o.path || ".",
    );
    if (o.children) {
      for (const k of o.children) visit(k, here);
      return;
    }
    if (
      o.isa === "PBXFileReference" ||
      o.isa === "PBXFileSystemSynchronizedRootGroup"
    )
      refs[id] = covered(here);
  }
  visit(graph.objects[graph.rootObject].mainGroup, projectDir);
  for (const o of Object.values(graph.objects))
    if (o.isa === "XCBuildConfiguration")
      for (const [k, v] of Object.entries(o.buildSettings || {})) {
        if (
          [
            "INFOPLIST_FILE",
            "CODE_SIGN_ENTITLEMENTS",
            "SWIFT_OBJC_BRIDGING_HEADER",
            "GCC_PREFIX_HEADER",
          ].includes(k) &&
          v
        ) {
          const path = String(v).replace(/^\$\((SRCROOT|PROJECT_DIR)\)\//, "");
          requireThat(
            !path.includes("$"),
            "需要把构建配置引用解析到明确文件：" + k,
          );
          covered(resolve(projectDir, path));
        }
      }
  return { graph, refs, inputs: [...inputs] };
}
export async function coveredProject(p, c, paths) {
  const { inputs } = await graphInputs(p, c);
  for (const rel of inputs)
    requireThat(
      paths.some((k) => k === rel || rel.startsWith(k + "/")),
      "Xcode 引用了未登记的本机输入：" + rel,
    );
}
export async function inspectXcode(dir, project, branch, tracked) {
  const { graph, refs, inputs } = await graphInputs({ dir }, { project }),
    o = graph.objects,
    apps = Object.entries(o).filter(
      ([, v]) =>
        v.isa === "PBXNativeTarget" &&
        v.productType === "com.apple.product-type.application",
    );
  requireThat(apps.length === 1, "请在配置中指定要交付的 App target");
  const [id, app] = apps[0];
  const schemes = tracked.filter(
    (f) =>
      f.startsWith(project + "/xcshareddata/xcschemes/") &&
      f.endsWith(".xcscheme"),
  );
  const available = [];
  for (const f of schemes) {
    requireThat(
      (await realpath(join(dir, f))) === join(dir, f),
      "共享 scheme 不是原目录内的文件",
    );
    const xml = await readFile(join(dir, f), "utf8");
    if (
      xml
        .split("</BuildAction>")[0]
        .includes('BlueprintIdentifier = "' + id + '"') ||
      xml
        .split("</BuildAction>")[0]
        .includes('BlueprintIdentifier="' + id + '"')
    )
      available.push(basename(f, ".xcscheme"));
  }
  requireThat(
    available.length === 1,
    "需要一个明确的共享 App scheme；可改用配置登记",
  );
  const configurations = o[app.buildConfigurationList].buildConfigurations.map(
    (k) => o[k],
  );
  const bundleId = configurations.find((v) => v.name === "Debug")?.buildSettings
    ?.PRODUCT_BUNDLE_IDENTIFIER;
  requireThat(
    typeof bundleId === "string" && !bundleId.includes("$"),
    "需要在配置中填写 Debug App 的 Bundle ID",
  );
  const fixed = app.buildPhases
    .map((k) => o[k])
    .filter((p) => p.isa === "PBXSourcesBuildPhase")
    .flatMap((p) => p.files.map((k) => refs[o[k].fileRef]));
  const groups = (app.fileSystemSynchronizedGroups || [])
    .map((k) => refs[k])
    .filter(Boolean);
  const write = [
    ...new Set(
      [
        ...fixed,
        ...tracked.filter((p) => groups.some((g) => p.startsWith(g + "/"))),
      ].filter((p) => p && /\.(?:swift|m|mm)$/i.test(p)),
    ),
  ];
  requireThat(write.length, "没有找到原 app target 的产品源文件");
  return {
    branch,
    write,
    read: [],
    checks: [
      {
        id: "ui",
        kind: "ios-ui",
        testData: "synthetic-offline",
        project,
        scheme: available[0],
        product: o[app.productReference].path,
        bundleId,
        inputs,
        description:
          "从原 App 正常启动，在专用 iPhone 模拟器上按 QA 设计的操作和断言验收；PM、设计师核对实际截图。",
      },
    ],
  };
}
export async function assertHostFrame(base, f) {
  requireThat(
    typeof f?.file === "string" &&
      /^ios-[a-zA-Z0-9]{6}\/frame-[1-9]\d*-[1-9]\d*\.png$/.test(f.file),
    "走查画面路径无效",
  );
  const path = join(base, f.file);
  requireThat(
    (await realpath(path)) === join(await realpath(base), f.file),
    "走查截图不是本次验收文件",
  );
  const data = await readFile(path);
  requireThat(
    data.length > 32 &&
      data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      sha(data) === f.hash,
    "本版走查画面已改变",
  );
  return data;
}
// Check the linked executable and resources; installation may add signatures and metadata.
async function installedBuild(app, installed) {
  async function files(dir, prefix = "") {
    const entries = [];
    for (const e of await readdir(join(dir, prefix), { withFileTypes: true })) {
      const p = prefix + e.name;
      if (
        e.name === "_CodeSignature" ||
        e.name === "embedded.mobileprovision" ||
        e.name === "SC_Info"
      )
        continue;
      if (e.isDirectory()) entries.push(...(await files(dir, p + "/")));
      else if (e.isFile()) entries.push(p);
      else throw Error("安装包包含无法核对的链接：" + p);
    }
    return entries;
  }
  const rows = [];
  for (const p of (await files(app)).sort()) {
    const expected = sha(await readFile(join(app, p)));
    requireThat(
      expected === sha(await readFile(join(installed, p))),
      "安装的产物不一致：" + p,
    );
    rows.push([p, expected]);
  }
  return sha(JSON.stringify(rows));
}
const optional = async (path) => {
  try {
    return await json(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
};
export async function hostIOSBatch(h, cases, base, stage) {
  const c = iosProfile(h.p),
    pending = join(base, "simulator.json");
  await mkdir(base, { recursive: true });
  const recover = async () => {
    const old = await optional(pending);
    if (!old) return;
    requireThat(
      /^EVE host [a-f0-9-]{36}$/.test(old.name),
      "模拟器恢复记录无效",
    );
    const devices = Object.values(
      JSON.parse(await sim("list", "devices", "-j")).devices,
    ).flat();
    for (const d of devices.filter((d) => d.name === old.name))
      await sim("delete", d.udid);
    await rm(pending);
  };
  await recover();
  const selected = await simulator(),
    name = "EVE host " + randomUUID(),
    folder = await mkdtemp(join(base, "ios-"));
  await save(pending, { name });
  const device = (
    await sim("create", name, selected.deviceTypeIdentifier, selected.runtime)
  ).trim();
  try {
    const dest = "platform=iOS Simulator,id=" + device,
      derived = join(folder, "host-build");
    const opts = [
      "-configuration",
      "Debug",
      "-destination",
      dest,
      "-disableAutomaticPackageResolution",
      "-skipPackageUpdates",
    ];
    // Build the registered product, not the runner's project. Use no Apple account or signing identity.
    let buildError;
    try {
      await xcode(
        "xcodebuild",
        [
          "-project",
          join(h.p.dir, c.project),
          "-scheme",
          c.scheme,
          ...opts,
          "-derivedDataPath",
          derived,
          "CODE_SIGNING_ALLOWED=NO",
          "build",
        ],
        h.p.dir,
      );
    } catch (e) {
      buildError = e;
    }
    if (buildError) {
      let msg = String(buildError.stdout || buildError.stderr || "");
      await save(join(folder, "build.log"), msg);
      const errors = msg
        .split("\n")
        .filter((l) => l.includes("error:"))
        .slice(-5)
        .join("\n")
        .slice(-1600);
      if (
        stage === "candidate" &&
        /\.(swift|m|mm|h):\d+:\d+: error:/.test(errors)
      )
        return cases.map((t) => ({
          ...t,
          passed: false,
          error: errors,
          kind: "compile-failure",
        }));
      throw Error(
        "原 App 构建未完成：" + (errors || join(folder, "build.log")),
      );
    }
    const app = join(
      derived,
      "Build/Products/Debug-iphonesimulator",
      c.product,
    );
    const actual = (
      await xcode("plutil", [
        "-extract",
        "CFBundleIdentifier",
        "raw",
        join(app, "Info.plist"),
      ])
    ).trim();
    requireThat(actual === c.bundleId, "构建产物不是登记的 App");
    await sim("bootstatus", device, "-b");
    await sim("install", device, app);
    const installed = (
        await sim("get_app_container", device, c.bundleId, "app")
      ).trim(),
      installHash = await installedBuild(app, installed);
    const work = join(folder, "independent-runner");
    await mkdir(work);
    await cp(runnerProject, join(work, "EVEHostQA.xcodeproj"), {
      recursive: true,
    });
    const swift = suite(cases, 0, c.bundleId);
    await save(join(work, "AcceptanceTests.swift"), swift);
    const bundle = join(folder, "Run.xcresult");
    let testError;
    try {
      await xcode(
        "xcodebuild",
        [
          "-project",
          join(work, "EVEHostQA.xcodeproj"),
          "-scheme",
          "EVEHostQA",
          ...opts,
          "-derivedDataPath",
          join(folder, "qa-build"),
          "-parallel-testing-enabled",
          "NO",
          "-resultBundlePath",
          bundle,
          "test",
        ],
        work,
      );
    } catch (e) {
      testError = e;
      await save(
        join(folder, "test.log"),
        String(e.stdout || "") + String(e.stderr || ""),
      );
    }
    const summary = await result(
        "get",
        "test-results",
        "summary",
        "--path",
        bundle,
      )
        .then(JSON.parse)
        .catch(() => null),
      d = summary?.devicesAndConfigurations?.[0]?.device;
    requireThat(
      summary &&
        ["Passed", "Failed"].includes(summary.result) &&
        d?.deviceId === device &&
        !summary.skippedTests &&
        (summary.passedTests || 0) + (summary.failedTests || 0) ===
          cases.length,
      "XCUITest 没有从指定设备返回完整结果：" + folder,
    );
    const failures = new Map();
    for (const f of summary.testFailures || []) {
      const num = /testCase(\d+)\(/.exec(
        f.testName || f.testIdentifierString || "",
      )?.[1];
      requireThat(
        num &&
          /XCTAssert|Failed to tap|Failed to swipe/i.test(
            f.failureText || "",
          ) &&
          !/\.runningForeground|Failed to launch|not running/i.test(
            f.failureText || "",
          ),
        "XCUITest 运行环境未完成：" +
          String(f.failureText || folder).slice(0, 500),
      );
      failures.set(Number(num), String(f.failureText).slice(0, 700));
    }
    requireThat(
      failures.size === (summary.failedTests || 0) &&
        !!testError === !!failures.size,
      "测试进程与断言记录不一致",
    );
    const shots = join(folder, "shots");
    await mkdir(shots);
    await result(
      "export",
      "attachments",
      "--path",
      bundle,
      "--output-path",
      shots,
      "--filter",
      "*.png",
    );
    const manifest = await json(join(shots, "manifest.json"));
    const receipts = [];
    for (const [i, t] of cases.entries()) {
      const n = i + 1,
        err = failures.get(n),
        frames = [];
      if (!err)
        for (const step of checkpoints(t.steps)) {
          const label = "frame-" + n + "-" + step,
            att = findShot(manifest, n, label, device),
            data = await readFile(join(shots, att.exportedFileName));
          await save(join(folder, label + ".png"), data);
          frames.push({
            step,
            file: basename(folder) + "/" + label + ".png",
            hash: sha(data),
            timestamp: att.timestamp,
          });
        }
      receipts.push({
        ...t,
        passed: !err,
        ...(err ? { error: err } : {}),
        frames,
        bundleId: c.bundleId,
        scheme: c.scheme,
        device: d.deviceName || selected.name,
        deviceId: device,
        runtime: selected.runtime,
        osBuild: d.osBuildNumber,
        installHash,
        runnerHash: sha(swift),
        result: basename(folder) + "/Run.xcresult",
        summaryHash: sha(JSON.stringify(summary)),
      });
    }
    await save(join(folder, "summary.json"), summary);
    requireThat(
      installHash === (await installedBuild(app, installed)),
      "走查期间安装的 App 已改变",
    );
    return receipts;
  } finally {
    await recover();
  }
}
