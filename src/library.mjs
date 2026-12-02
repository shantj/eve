import {
  readdir,
  readFile,
  realpath,
  stat,
  mkdir,
  mkdtemp,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, dirname, resolve, relative, isAbsolute, sep } from "node:path";
import { homedir } from "node:os";
import { parse as toml } from "smol-toml";
import { parse as yaml } from "yaml";
import { root, json, save, sha } from "./files.mjs";

export const libraryDir = join(dirname(root), "academy");
export const codexHome = () =>
  process.env.EVE_CODEX_SOURCE ||
  process.env.CODEX_HOME ||
  join(homedir(), ".codex");
export async function optional(path) {
  try {
    return await json(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
async function dirs(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter(
        (e) =>
          !e.name.startsWith(".") && (e.isDirectory() || e.isSymbolicLink()),
      )
      .map((e) => e.name)
      .sort();
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
async function config(path) {
  try {
    return toml(await readFile(path, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw Error("Codex 配置无法解析，保留上次的能力目录。");
  }
}
const hostNames = new Set([
  "codex_app",
  "computer-use",
  "cua_repl",
  "node_repl",
  "artifact_session",
]);
const norm = (s) => s.toLowerCase().replaceAll("_", "-");
export async function discover({
  home = codexHome(),
  user = homedir(),
  workspace = process.cwd(),
  host = {},
} = {}) {
  const global = await config(join(home, "config.toml")),
    local = await config(join(workspace, ".codex", "config.toml"));
  const plugins = { ...global.plugins, ...local.plugins },
    switches = [
      ...(global.skills?.config || []),
      ...(local.skills?.config || []),
    ];
  const skills = [],
    servers = new Map(),
    diagnostics = [];
  async function scan(base, source, enabled) {
    for (const name of await dirs(base)) {
      const file = join(base, name, "SKILL.md");
      let body;
      try {
        body = await readFile(file, "utf8");
      } catch (e) {
        if (e.code === "ENOENT") continue;
        throw e;
      }
      const fm = body.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
      let meta;
      try {
        meta = fm ? yaml(fm[1]) : null;
      } catch {}
      if (dirname(await realpath(file)) !== (await realpath(dirname(file)))) {
        diagnostics.push(
          source + ":" + name + " 的入口指向课程目录外，未读取。",
        );
        continue;
      }
      const skillName = typeof meta?.name === "string" ? meta.name : name;
      const disabled = switches.findLast(
        (x) =>
          x.path &&
          [resolve(file), dirname(resolve(file))].includes(
            resolve(x.path.replace(/^~(?=\/)/, user)),
          ),
      );
      skills.push({
        id: source + ":" + name,
        name: skillName,
        description: String(meta?.description || "").slice(0, 1500),
        source,
        enabled: enabled && disabled?.enabled !== false,
        file: await realpath(file),
        hash: sha(body),
        characters: body.length,
      });
    }
  }
  function add(name, spec, source, enabled) {
    const id = norm(name),
      existing = servers.get(id) || {
        id,
        name,
        origins: [],
        enabled: false,
        toolNames: [],
      };
    existing.origins.push({ source, enabled });
    existing.enabled ||= enabled;
    servers.set(id, existing);
    if (!spec || (!enabled && existing.spec)) return;
    if (!existing.spec || source === "config") existing.spec = spec;
  }
  await scan(join(home, "skills"), "personal", true);
  await scan(join(home, "skills", ".system"), "system", true);
  await scan(join(user, ".agents", "skills"), "agents", true);
  await scan(join(workspace, ".agents", "skills"), "project", true);
  const cache = join(home, "plugins", "cache");
  for (const market of await dirs(cache))
    for (const plug of await dirs(join(cache, market))) {
      const key = plug + "@" + market,
        enabled = plugins[key]?.enabled === true;
      const versions = (await dirs(join(cache, market, plug))).sort((a, b) =>
        a.localeCompare(b, "en", { numeric: true }),
      );
      if (!versions.length) continue;
      const ver = versions.at(-1),
        loc = join(cache, market, plug, ver);
      await scan(join(loc, "skills"), key, enabled);
      const manifest = await optional(join(loc, ".mcp.json"));
      for (const [name, server] of Object.entries(
        manifest?.mcpServers || manifest || {},
      ))
        add(name, server, key, enabled);
    }
  const conf = { ...global.mcp_servers, ...local.mcp_servers };
  for (const [name, spec] of Object.entries(conf))
    add(name, spec, "config", spec.enabled !== false);
  for (const [name, tools] of Object.entries(host)) {
    add(name, null, "desktop-session", true);
    servers.get(norm(name)).toolNames = tools;
  }
  const mcp = [...servers.values()].map(({ spec, ...s }) => {
    const configured =
      conf[s.name] || Object.entries(conf).find(([k]) => norm(k) === s.id)?.[1];
    const enabled = configured?.enabled === false ? false : s.enabled;
    let endpointHost = "";
    try {
      endpointHost = new URL(spec?.url).hostname;
    } catch {}
    const transport = spec?.command ? "stdio" : spec?.url ? "http" : "host";
    return {
      ...s,
      enabled,
      transport,
      endpointHost,
      state: !enabled
        ? "disabled"
        : hostNames.has(s.name) || transport === "host"
          ? "host"
          : "unverified",
    };
  });
  return {
    skills: skills.sort((a, b) => a.id.localeCompare(b.id)),
    mcp: mcp.sort((a, b) => a.id.localeCompare(b.id)),
    diagnostics,
  };
}
export async function catalog() {
  return (
    (await optional(join(libraryDir, "catalog.json"))) || {
      skills: [],
      mcp: [],
      syncedAt: null,
    }
  );
}
// Keep local reference material and assets. Nothing in this package is installed or executed.
async function snapshotSkill(s) {
  const src = dirname(s.file),
    walk = async (rel, files) => {
      for (const entry of (
        await readdir(join(src, rel), { withFileTypes: true })
      ).sort((a, b) => a.name.localeCompare(b.name))) {
        const n = entry.name;
        if (
          n.startsWith(".") ||
          [
            "node_modules",
            "__pycache__",
            "auth.json",
            "credentials.json",
            "keychain.json",
            "id_rsa",
            "id_ed25519",
          ].includes(n) ||
          /\.(?:p8|p12|pem|key|mobileprovision|pyc)$/i.test(n)
        )
          continue;
        const path = join(rel, n);
        if (entry.isDirectory()) await walk(path, files);
        else if (entry.isFile())
          files.push([path, await readFile(join(src, path))]);
      }
    };
  const files = [];
  await walk("", files);
  if (s.source.includes("@")) {
    for (const name of [
      "LICENSE",
      "LICENSE.md",
      "LICENSE.txt",
      "NOTICE",
      "COPYING",
    ]) {
      const p = join(src, "..", "..", name);
      try {
        if ((await stat(p)).isFile() && (await realpath(p)) === resolve(p))
          files.push(["_attribution/" + name, await readFile(p)]);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
  }
  const doc = files.find(([p]) => p === "SKILL.md");
  if (!doc || sha(doc[1]) !== s.hash) throw Error("同步期间课程已改变，请重试");
  const digest = sha(JSON.stringify(files.map(([p, b]) => [p, sha(b)])));
  const base = join(libraryDir, "packages"),
    target = join(base, digest);
  await mkdir(base, { recursive: true });
  try {
    await stat(join(target, "SKILL.md"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    const tmp = await mkdtemp(join(base, ".copy-"));
    try {
      for (const [p, b] of files) {
        await mkdir(dirname(join(tmp, p)), { recursive: true });
        await writeFile(join(tmp, p), b, { mode: 0o600 });
      }
      try {
        await rename(tmp, target);
      } catch (e) {
        if (!["EEXIST", "ENOTEMPTY"].includes(e.code)) throw e;
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
  return {
    ...s,
    origin: s.file,
    file: join(target, "SKILL.md"),
    packageHash: digest,
    files: files.length,
  };
}
export async function syncLibrary(opts = {}) {
  const host =
    opts.host ?? (await optional(join(libraryDir, "session.json"))) ?? {};
  if (opts.host) await save(join(libraryDir, "session.json"), opts.host);
  const fresh = await discover({ ...opts, host });
  const skills = [];
  for (const s of fresh.skills)
    skills.push(s.enabled ? await snapshotSkill(s) : s);
  const record = { ...fresh, skills, syncedAt: new Date().toISOString() };
  await save(join(libraryDir, "catalog.json"), record);
  return record;
}
export async function readLesson(
  skill,
  resource = "SKILL.md",
  offset = 0,
  limit = 6000,
) {
  if (
    !skill?.enabled ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 12000 ||
    isAbsolute(resource) ||
    !resource.endsWith(".md") ||
    resource.split(/[\\/]/).some((p) => p === ".." || p.startsWith("."))
  )
    throw Error("无效或未启用的课程材料");
  const src = await readFile(skill.file, "utf8");
  if (sha(src) !== skill.hash)
    throw Error("课程已更新，请重新同步并学习当前版本");
  const base = await realpath(dirname(skill.file)),
    file = await realpath(join(base, resource)),
    rel = relative(base, file);
  if (
    rel === ".." ||
    rel.startsWith(".." + sep) ||
    isAbsolute(rel) ||
    !(await stat(file)).isFile()
  )
    throw Error("课程引用超出技能目录");
  const text = resource === "SKILL.md" ? src : await readFile(file, "utf8");
  return {
    id: skill.id,
    hash: sha(text),
    resource,
    offset,
    total: text.length,
    text: text.slice(offset, offset + limit),
  };
}
export const curriculum = {
  ops: "documents",
  product: "ios-design-doc-writer",
  growth: "spreadsheets",
  design: "frontend-design",
  cto: "karpathy-guidelines",
  ios: "figma-swiftui",
  platform: "karpathy-guidelines",
  qa: "axe",
  release: "pdf",
};
export function primarySkill(owner, c) {
  return c.skills.find(
    (s) =>
      s.enabled &&
      (s.name.toLowerCase() === curriculum[owner] ||
        s.id.endsWith(":" + curriculum[owner])),
  );
}
export function publicCatalog(c) {
  return { ...c, skills: c.skills.map(({ file, origin, ...rest }) => rest) };
}
