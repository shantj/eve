// A checkout profile is supplied locally by the operator, never by a Bot.
import { execFile } from "node:child_process";
import { promisify, isDeepStrictEqual } from "node:util";
import { dirname, isAbsolute, join } from "node:path";
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rm,
} from "node:fs/promises";
import { root, save, json, locked, sha } from "./files.mjs";
import { createHash } from "node:crypto";
import {
  iosProfile,
  iosCase,
  hostIOSBatch,
  assertHostFrame,
  coveredProject,
  inspectXcode,
} from "./host-ios.mjs";
const exec = promisify(execFile),
  home = join(root, ".bot-company", "repositories");
const ensure = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const ident = (x) => typeof x === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(x);
const pathOK = (x) =>
  typeof x === "string" &&
  x.length < 240 &&
  x.split("/").every((p) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(p)) &&
  !Object.hasOwn(Object.prototype, x);
const brief = (x, n) =>
  typeof x === "string" && x.trim().length && x.length <= n;
const env = {
  PATH: "/usr/bin:/bin",
  LC_ALL: "C",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
};
async function git(dir, ...args) {
  return (
    await exec(
      "/usr/bin/git",
      [
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=/dev/null",
        "-C",
        dir,
        ...args,
      ],
      { env, timeout: 8000, maxBuffer: 512000 },
    )
  ).stdout;
}
async function checkout(p) {
  ensure(
    (await realpath(p.dir)) === p.dir &&
      (await git(p.dir, "rev-parse", "--show-toplevel")).trimEnd() === p.dir,
    "目录不是原 checkout",
  );
  ensure(
    (await git(p.dir, "symbolic-ref", "--short", "HEAD")).trimEnd() ===
      p.branch,
    "分支已改变；不切换用户分支",
  );
  return (await git(p.dir, "rev-parse", "HEAD")).trim();
}
async function contents(p, file, head) {
  const path = join(p.dir, file);
  ensure((await realpath(path)) === path, "不接受符号链接：" + file);
  if (dirname(path) !== p.dir)
    ensure(
      (await git(dirname(path), "rev-parse", "--show-toplevel")).trimEnd() ===
        p.dir,
      "路径属于嵌套仓库：" + file,
    );
  const st = await lstat(path);
  ensure(
    st.isFile() && st.nlink === 1 && st.size <= 64000,
    "需要普通的小型文本文件：" + file,
  );
  const ls = (await git(p.dir, "ls-tree", head, "--", file))
    .trimEnd()
    .split(/\s+/);
  ensure(
    ["100644", "100755"].includes(ls[0]) && ls[1] === "blob" && ls[3] === file,
    "文件不在原提交：" + file,
  );
  ensure(
    (await git(p.dir, "ls-files", "--stage", "--", file)).trimEnd() ===
      ls[0] + " " + ls[2] + " 0\t" + file,
    "目标文件已暂存或有冲突：" + file,
  );
  ensure(
    Boolean(st.mode & 0o111) === (ls[0] === "100755"),
    "文件权限已改变：" + file,
  );
  const bytes = await readFile(path),
    text = bytes.toString("utf8");
  ensure(
    Buffer.from(text).equals(bytes) && !text.includes("\0"),
    "文件必须是 UTF-8 文本：" + file,
  );
  return { text, blob: ls[2] };
}
function validateProfile(p) {
  ensure(
    ident(p.id) && brief(p.branch, 200) && isAbsolute(p.dir),
    "需要项目 id、绝对路径和分支",
  );
  ensure(
    Array.isArray(p.write) && p.write.length && Array.isArray(p.read),
    "请注明可改和只读文件",
  );
  const all = [...p.write, ...p.read];
  ensure(
    all.length <= 32 &&
      all.every(pathOK) &&
      new Set(all.map((x) => x.toLowerCase())).size === all.length,
    "路径不合法或重复",
  );
  ensure(
    Array.isArray(p.checks) &&
      p.checks.length > 0 &&
      p.checks.length <= 12 &&
      new Set(p.checks.map((c) => c.id)).size === p.checks.length,
    "需登记 1–12 个不同的宿主验收入口",
  );
  for (const c of p.checks) {
    if (c.kind === "ios-ui") {
      iosProfile(p);
      ensure(
        ident(c.id) &&
          brief(c.description, 400) &&
          Array.isArray(c.inputs) &&
          c.inputs.length &&
          c.inputs.length <= 48 &&
          c.inputs.every(pathOK),
        "登记 iOS 构建依赖的目录或文件",
      );
      continue;
    }
    ensure(!c.kind, "未知验收入口");
    ensure(
      ident(c.id) &&
        brief(c.description, 400) &&
        isAbsolute(c.program) &&
        Array.isArray(c.args) &&
        c.args.length <= 20 &&
        c.args.every(
          (x) => typeof x === "string" && x.length <= 2000 && !x.includes("\0"),
        ),
      "宿主检查需要 id、说明、固定程序和参数",
    );
    ensure(
      c.parameters
        ? c.stdout === undefined &&
            ["json", "text"].includes(c.output) &&
            Array.isArray(c.parameters) &&
            c.parameters.length <= 8 &&
            c.parameters.every(
              (p) =>
                brief(p.name, 100) &&
                (p.values === "word" ||
                  (Array.isArray(p.values) &&
                    p.values.length <= 50 &&
                    p.values.length &&
                    p.values.every((v) => brief(v, 160)))),
            )
        : typeof c.stdout === "string" && c.stdout.length <= 4000,
      "需要固定预期输出，或可由 QA 选择的参数与输出格式",
    );
  }
}
export async function registerRepository(v) {
  const p = {
    id: v.id,
    dir: v.dir,
    branch: v.branch,
    write: v.write,
    read: v.read ?? [],
    checks: v.checks,
  };
  validateProfile(p);
  if (iosProfile(p))
    ensure(
      iosProfile(p).testData === "synthetic-offline",
      "原 App 入口须明确使用离线合成数据；不在员工走查中启用个人账号或真实会话",
    );
  p.dir = await realpath(p.dir);
  for (const c of p.checks) {
    if (c.kind === "ios-ui") continue;
    c.program = await realpath(c.program);
    ensure(
      !c.program.startsWith(p.dir + "/") && (await lstat(c.program)).isFile(),
      "命令必须是仓库外安装的工具",
    );
  }
  await snapshot(p);
  await mkdir(home, { recursive: true });
  const f = await open(join(home, p.id + ".json"), "wx", 0o600);
  try {
    await f.writeFile(JSON.stringify(p));
  } finally {
    await f.close();
  }
  return { id: p.id, branch: p.branch, dir: p.dir };
}
export async function inspectRepository(path) {
  ensure(
    typeof path === "string" && isAbsolute(path),
    "请输入本机 Git 根目录的绝对路径",
  );
  const dir = await realpath(path);
  ensure(
    (await git(dir, "rev-parse", "--show-toplevel")).trimEnd() === dir,
    "请选择 Git 仓库根目录",
  );
  const branch = (await git(dir, "symbolic-ref", "--short", "HEAD")).trimEnd();
  const tracked = (await git(dir, "ls-files", "-z"))
      .split("\0")
      .filter(Boolean),
    projects = tracked.filter((f) => f.endsWith(".xcodeproj/project.pbxproj"));
  ensure(
    projects.length === 1 && pathOK(projects[0]),
    "自动识别需要一个已跟踪的 Xcode 工程；其他项目请导入维护者提供的配置",
  );
  const project = dirname(projects[0]);
  const p = {
    id: "app-" + sha(dir + "\0" + branch).slice(0, 12),
    dir,
    ...(await inspectXcode(dir, project, branch, tracked)),
  };
  validateProfile(p);
  await snapshot(p);
  return p;
}
export async function repositories() {
  let files;
  try {
    files = await readdir(home);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  return Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        const { id, branch, dir } = await json(join(home, f));
        return { id, branch, dir };
      }),
  );
}
async function snapshot(p) {
  const head = await checkout(p),
    files = {};
  let size = 0;
  for (const file of [...p.write, ...p.read]) {
    const { text, blob } = await contents(p, file, head);
    ensure(
      text === (await git(p.dir, "cat-file", "blob", blob)),
      "登记范围中有未提交内容：" + file,
    );
    size += Buffer.byteLength(text);
    ensure(size <= 96000, "文件范围超过 96 KB，请缩小范围");
    files[file] = text;
  }
  await checkBuildInputs(p, head);
  ensure(head === (await checkout(p)), "立项期间分支已改变");
  return { p, head, files };
}
export async function bindRepository(id) {
  ensure(ident(id), "无效的项目编号");
  return snapshot(await json(join(home, id + ".json")));
}
export const hostContext = (h) => ({
  project: h.p.id,
  branch: h.p.branch,
  head: h.head,
  write: h.p.write,
  read: h.p.read,
  files: h.files,
  checks: h.p.checks.map(
    ({
      id,
      kind,
      description,
      stdout,
      parameters,
      output,
      bundleId,
      scheme,
      testData,
    }) => ({
      id,
      description,
      expectedStdout: stdout,
      parameters,
      output,
      kind,
      bundleId,
      scheme,
      testData,
    }),
  ),
});
export function renderEdits(h, content) {
  const v = JSON.parse(content),
    next = { ...h.files };
  ensure(
    Object.keys(v).join() === "edits" &&
      Array.isArray(v.edits) &&
      v.edits.length &&
      v.edits.length <= 48,
    '候选必须为 {"edits":[{"file","before","after"}]}',
  );
  for (const e of v.edits) {
    ensure(
      e &&
        Object.keys(e).sort().join() === "after,before,file" &&
        h.p.write.includes(e.file) &&
        typeof e.before === "string" &&
        e.before.length &&
        typeof e.after === "string" &&
        !e.after.includes("\0") &&
        e.before !== e.after,
      "改动必须精确命中登记的可写文件",
    );
    const t = next[e.file],
      i = t.indexOf(e.before);
    ensure(
      i !== -1 && t.indexOf(e.before, i + 1) === -1,
      "改动前文本必须唯一且逐字匹配：" + e.file,
    );
    next[e.file] = t.slice(0, i) + e.after + t.slice(i + e.before.length);
    ensure(
      Buffer.byteLength(next[e.file]) <= 64000 &&
        Buffer.from(next[e.file]).toString() === next[e.file],
      "改后文本无效或过长",
    );
  }
  ensure(
    h.p.write.some((f) => next[f] !== h.files[f]),
    "需要实际改动",
  );
  return next;
}
async function observe(h) {
  ensure((await checkout(h.p)) === h.head, "HEAD 已改变，拒绝使用旧版签核");
  await checkBuildInputs(h.p, h.head);
  const current = {};
  for (const f of Object.keys(h.files))
    current[f] = (await contents(h.p, f, h.head)).text;
  return current;
}
async function checkBuildInputs(p, head) {
  const c = iosProfile(p);
  if (!c) return;
  const graph = c.project + "/project.pbxproj",
    scheme = c.project + "/xcshareddata/xcschemes/" + c.scheme + ".xcscheme",
    paths = [...new Set([graph, scheme, ...c.inputs, ...p.write, ...p.read])];
  await coveredProject(p, c, paths);
  const tree = (
    await git(p.dir, "ls-tree", "-rz", "--full-tree", head, "--", ...paths)
  )
    .split("\0")
    .filter(Boolean);
  ensure(tree.length && tree.length <= 3000, "需缩小或补充构建输入范围");
  const stage = (await git(p.dir, "ls-files", "--stage", "-z", "--", ...paths))
    .split("\0")
    .filter(Boolean);
  ensure(
    !(await git(p.dir, "ls-files", "--others", "-z", "--", ...paths)) &&
      stage.length === tree.length,
    "构建范围包含未登记或新暂存的文件",
  );
  const indexed = new Set(stage),
    seen = new Set();
  for (const entry of tree) {
    const m = /^(100644|100755) blob ([a-f0-9]+)\t(.+)$/u.exec(entry);
    ensure(
      m && indexed.has(m[1] + " " + m[2] + " 0\t" + m[3]),
      "构建依赖的链接、索引或版本有改动",
    );
    const f = m[3],
      path = join(p.dir, f);
    seen.add(f);
    ensure((await realpath(path)) === path, "构建依赖为链接：" + f);
    if (p.write.includes(f)) continue;
    const b = await readFile(path);
    ensure(
      createHash(head.length === 40 ? "sha1" : "sha256")
        .update("blob " + b.length + "\0")
        .update(b)
        .digest("hex") === m[2],
      "构建依赖有未提交修改：" + f,
    );
  }
  ensure(
    paths.every(
      (p) => seen.has(p) || [...seen].some((f) => f.startsWith(p + "/")),
    ),
    "构建范围中有不存在的路径",
  );
  const pbx = await readFile(join(p.dir, graph), "utf8"),
    xml = await readFile(join(p.dir, scheme), "utf8");
  ensure(
    !/PBXShellScriptBuildPhase|PBXBuildRule|XCLocalSwiftPackageReference|XCRemoteSwiftPackageReference|PBXLegacyTarget/.test(
      pbx,
    ) && !/<(?:PreActions|PostActions|ExecutionAction)\b/.test(xml),
    "含构建脚本或外部包的项目需专用构建适配",
  );
}
const evidenceBase = (s, h, content) =>
  join(
    home,
    ".locks",
    sha(h.p.dir),
    "evidence",
    sha(JSON.stringify([s.id, sha(content), h])),
  );
export async function hostFrame(s, h, content, f) {
  return assertHostFrame(evidenceBase(s, h, content), f);
}
export async function withdrawReviewedHost(s, h, content) {
  const dir = join(home, ".locks", sha(h.p.dir));
  return locked(dir, async () => {
    ensure(!(await optional(join(dir, "owner.json"))), "原仓库仍在验收中");
    await moveFiles(h, renderEdits(h, content), h.files);
  });
}
export function requireHostWalks(s) {
  if (!s.needsHostWalks) return;
  const proof = sha(JSON.stringify(s.verification)),
    seen = new Set([
      s.lead,
      s.writer,
      s.review?.by,
      s.verification?.by,
      s.walkers?.product,
      s.walkers?.design,
    ]);
  ensure(
    seen.size === 6 &&
      ["product", "design"].every((role) => {
        const vote = s.hostWalks?.[role];
        return (
          vote?.source === s.candidate?.source &&
          vote?.by === s.walkers[role] &&
          vote?.proof === proof &&
          vote?.passed
        );
      }),
    "尚无当前版本独立的 PM 和设计走查通过记录",
  );
}
function compare(a, b) {
  for (const f of Object.keys(a))
    ensure(a[f] === b[f], "文件内容已改变：" + f + "；保留当前内容");
}
export async function hostCurrent(h, content) {
  compare(await observe(h), renderEdits(h, content));
}
export async function assertHostReceipt(s, h, content) {
  await hostCurrent(h, content);
  const key = sha(JSON.stringify([s.id, sha(content), h]));
  const r = await json(
    join(home, ".locks", sha(h.p.dir), key + ".receipt.json"),
  );
  const { by, note, ...recorded } = s.verification || {};
  ensure(
    by === s.review?.qa &&
      s.review?.by === s.candidate?.reviewer &&
      new Set([by, s.review.by, s.candidate.author]).size === 3 &&
      isDeepStrictEqual(r, recorded) &&
      r.source === sha(content) &&
      r.passed &&
      r.checks?.length &&
      r.checks.every((c) => c.passed) &&
      r.baseline?.some((c) => !c.passed),
    "原仓库验收回执与本版不符",
  );
  if (iosProfile(h.p)) {
    const base = evidenceBase(s, h, content),
      summaries = new Set();
    ensure(
      r.checks[0].installHash !== r.baseline[0].installHash &&
        r.checks[0].runnerHash === r.baseline[0].runnerHash &&
        r.checks[0].osBuild === r.baseline[0].osBuild,
      "原版与交付版没有可比的同一套界面实测",
    );
    for (const c of [...r.baseline, ...r.checks]) {
      if (summaries.has(c.result)) continue;
      ensure(
        new RegExp("^ios-[a-zA-Z0-9]{6}/Run[.]xcresult$").test(c.result),
        "Xcode 回执路径无效",
      );
      const path = join(base, c.result);
      ensure(
        (await realpath(path)) === join(await realpath(base), c.result),
        "Xcode 回执已移动",
      );
      ensure(
        sha(JSON.stringify(await json(join(dirname(path), "summary.json")))) ===
          c.summaryHash,
        "Xcode 原始运行摘要已改变",
      );
      summaries.add(c.result);
    }
    for (const c of r.checks) {
      ensure(c.frames?.length, "缺少原 App 实测画面");
      for (const f of c.frames) await hostFrame(s, h, content, f);
    }
  }
}
function hunk(file, a, b) {
  const lines = (s, p) =>
    !s
      ? []
      : s
          .replace(/\n$/, "")
          .split("\n")
          .map((l) => p + l)
          .concat(s.endsWith("\n") ? [] : ["\\ No newline at end of file"]);
  const count = (s) => (s ? s.replace(/\n$/, "").split("\n").length : 0);
  return (
    "diff --git a/" +
    file +
    " b/" +
    file +
    "\n--- a/" +
    file +
    "\n+++ b/" +
    file +
    "\n@@ -" +
    (a ? "1" : "0") +
    "," +
    count(a) +
    " +" +
    (b ? "1" : "0") +
    "," +
    count(b) +
    " @@\n" +
    [...lines(a, "-"), ...lines(b, "+")].join("\n") +
    "\n"
  );
}
async function moveFiles(h, from, to) {
  const curr = await observe(h);
  let patch = "";
  for (const file of Object.keys(curr)) {
    ensure(
      curr[file] === from[file] || curr[file] === to[file],
      "文件有外部修改，已保留：" + file,
    );
    if (curr[file] !== to[file]) patch += hunk(file, curr[file], to[file]);
  }
  if (patch) {
    const path = join(home, ".locks", sha(h.p.dir), "pending.patch");
    await save(path, patch);
    await git(h.p.dir, "apply", "--whitespace=nowarn", "--", path);
  }
  compare(await observe(h), to);
}
async function runCheck(h, c) {
  ensure(
    process.platform === "darwin",
    "当前宿主执行器需要 macOS sandbox-exec",
  );
  const literals = [
    c.program,
    h.p.dir,
    ...Object.keys(h.files).map((f) => join(h.p.dir, f)),
  ]
    .map((x) => "(literal " + JSON.stringify(x) + ")")
    .join(" ");
  const policy =
    '(version 1)(deny default)(import "system.sb")(deny network*)(deny file-write*)(deny process-fork)(allow sysctl-read)(allow file-read-metadata file-test-existence)(allow process-exec (literal ' +
    JSON.stringify(c.program) +
    '))(allow file-read* file-map-executable (subpath "/opt/homebrew/Cellar") ' +
    literals +
    ")";
  try {
    const { stdout } = await exec(
      "/usr/bin/sandbox-exec",
      ["-p", policy, c.program, ...c.args],
      {
        cwd: h.p.dir,
        env: {
          PATH: "/usr/bin:/bin",
          LC_ALL: "C",
          HOME: "/var/empty",
          OPENSSL_CONF: "/dev/null",
        },
        timeout: 8000,
        killSignal: "SIGKILL",
        maxBuffer: 32768,
      },
    );
    if (c.output === "json") {
      let actual;
      try {
        actual = JSON.parse(stdout);
      } catch {
        return {
          id: c.id,
          passed: false,
          actual: stdout.slice(0, 4000),
          expected: c.expected,
          error: "入口没有返回 JSON",
        };
      }
      return {
        id: c.id,
        passed: isDeepStrictEqual(actual, c.expected),
        actual,
        expected: c.expected,
      };
    }
    return {
      id: c.id,
      passed: stdout === c.stdout,
      actual: stdout.slice(0, 4000),
      expected: c.stdout,
    };
  } catch (e) {
    if (
      typeof e.code !== "number" ||
      e.killed ||
      e.signal ||
      /sandbox-exec:|operation not permitted/i.test(e.stderr || "")
    )
      throw Error(
        "宿主检查无法运行：" +
          c.id +
          " " +
          String(e.stderr || e.message).slice(-600),
      );
    return {
      id: c.id,
      passed: false,
      exit: e.code,
      error: String(e.stderr || "").slice(-600),
      expected: c.stdout,
    };
  }
}
const optional = async (path) => {
  try {
    return await json(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
};
export async function hostVerification(s, h, content, items, onStart) {
  const defs = h.p.checks,
    exercised = new Set();
  ensure(
    Array.isArray(items) &&
      items.length &&
      items.length <= 32 &&
      s.criteria.every((c) => items.some((i) => i.criterion === c.id)),
    "QA 须覆盖每条标准",
  );
  const suite = items.map((i) => {
    ensure(
      s.criteria.some((c) => c.id === i.criterion) &&
        brief(i.evidence, 1000) &&
        brief(i.input, 2400),
      "QA 标准、输入或理由不符",
    );
    let id = i.input.trim(),
      args = [];
    if (id.startsWith("{")) {
      const parsed = JSON.parse(id);
      id = parsed.entry;
      args = parsed.args;
    }
    const c = defs.find((c) => c.id === id);
    if (c?.kind === "ios-ui") {
      exercised.add(c.id);
      return iosCase(c, i);
    }
    ensure(c && Array.isArray(args), "QA 须使用登记的宿主入口");
    exercised.add(c.id);
    if (!c.parameters) {
      ensure(!args.length, "固定检查没有额外参数");
      return { ...c, criterion: i.criterion, reason: i.evidence };
    }
    ensure(
      args.length === c.parameters.length &&
        args.every((v, n) => {
          const values = c.parameters[n].values;
          return (
            typeof v === "string" &&
            (values === "word"
              ? /^[\p{L}\p{N}_ ]{1,100}$/u.test(v)
              : values.includes(v))
          );
        }),
      "QA 参数不在登记范围内",
    );
    ensure(
      typeof i.expected === "string" && i.expected.length <= 4000,
      "需独立填写预期输出",
    );
    return {
      ...c,
      args: [...c.args, ...args],
      sample: args,
      ...(c.output === "json"
        ? { expected: JSON.parse(i.expected) }
        : { stdout: i.expected }),
      criterion: i.criterion,
      reason: i.evidence,
    };
  });
  ensure(
    defs.every((c) => exercised.has(c.id)),
    "QA 须覆盖每个登记入口",
  );
  const next = renderEdits(h, content),
    dir = join(home, ".locks", sha(h.p.dir)),
    journal = join(dir, "owner.json");
  const key = sha(JSON.stringify([s.id, sha(content), h])),
    record = join(dir, key + ".receipt.json");
  await mkdir(dir, { recursive: true });
  return locked(dir, async () => {
    let j = await optional(journal);
    if (j) ensure(j.key === key, "原仓库仍有待恢复的验收：" + j.mission);
    const cached = await optional(record);
    if (cached) {
      compare(await observe(h), cached.passed ? next : h.files);
      if (j) await rm(journal);
      return cached;
    }
    const suitePath = join(dir, sha(s.id) + ".suite.json");
    const original = await optional(suitePath),
      tests = [...(original?.tests || [])];
    if (!j) {
      const keyOf = ({ reason, ...spec }) => JSON.stringify(spec);
      const known = new Set(tests.map(keyOf));
      for (const c of suite) {
        const k = keyOf(c);
        if (!known.has(k)) {
          tests.push(c);
          known.add(k);
        }
      }
    }
    ensure(
      tests.length > 0 &&
        tests.length <= 32 &&
        (!iosProfile(h.p) ||
          tests.reduce((n, t) => n + t.steps.length, 0) <= 150),
      "验收用例过多或恢复时缺少原始计划",
    );
    const runSuite = async (stage) => {
      if (iosProfile(h.p))
        return hostIOSBatch(h, tests, evidenceBase(s, h, content), stage);
      const checks = [];
      for (const c of tests)
        checks.push({
          ...(await runCheck(h, c)),
          ...(c.sample ? { sample: c.sample } : {}),
          criterion: c.criterion,
          reason: c.reason,
        });
      return checks;
    };
    if (!j) {
      compare(await observe(h), h.files);
      const baseline = await runSuite("baseline");
      compare(await observe(h), h.files);
      ensure(
        baseline.some((c) => !c.passed),
        "原版已通过全部检查，无法据此证明候选完成目标",
      );
      await save(suitePath, { tests });
      await onStart?.();
      j = { key, mission: s.id, baseline };
      await save(journal, j);
    }
    if (!j.receipt) {
      await moveFiles(h, h.files, next);
      let checks;
      try {
        checks = await runSuite("candidate");
        compare(await observe(h), next);
      } catch (e) {
        await moveFiles(h, next, h.files);
        await rm(journal);
        throw e;
      }
      j.receipt = {
        engine: "host-checkout",
        branch: h.p.branch,
        head: h.head,
        worktree: h.p.dir,
        source: sha(content),
        checks,
        baseline: j.baseline,
        passed: checks.every((c) => c.passed),
      };
      await save(journal, j);
    }
    if (!j.receipt.passed) await moveFiles(h, next, h.files);
    else compare(await observe(h), next);
    await save(record, j.receipt);
    await rm(journal);
    return j.receipt;
  });
}
