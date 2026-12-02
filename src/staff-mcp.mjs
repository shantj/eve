import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "smol-toml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { codexHome, libraryDir, catalog, optional } from "./library.mjs";
import { save, sha } from "./files.mjs";
// Only these read operations can be issued by autonomous workers. Enumeration does not grant execution.
const policies = {
  openaideveloperdocs: {
    all: [
      "list_openai_docs",
      "search_openai_docs",
      "fetch_openai_doc",
      "list_api_endpoints",
    ],
  },
  maestro: {
    qa: ["cheat_sheet", "check_flow_syntax"],
    ios: ["cheat_sheet", "check_flow_syntax"],
    design: ["cheat_sheet"],
  },
  "kusto-cloudtest": {
    growth: ["kusto_known_services"],
    platform: ["kusto_known_services"],
  },
  "kusto-dashboard": { growth: ["dashboard_auth_status"] },
  figma: { design: ["whoami"], ios: ["whoami"] },
  notion: { ops: ["notion-get-self"] },
  gmail: { release: ["list_labels"] },
  "google-calendar": { ops: ["list_calendars"] },
  slack: { ops: ["slack_auth_test"] },
};
const norm = (s) => s.toLowerCase().replaceAll("_", "-");
export const allowed = (owner, id, tool) =>
  !!policies[id] &&
  [...(policies[id].all || []), ...(policies[id][owner] || [])].includes(tool);
async function connection(server) {
  const home = codexHome(),
    global = parse(await readFile(join(home, "config.toml"), "utf8"));
  let spec = Object.entries(global.mcp_servers || {}).find(
    ([k]) => norm(k) === server.id,
  )?.[1];
  if (spec?.enabled === false || !server.enabled) throw Error("disabled");
  if (!spec && server.transport === "http" && server.endpointHost) {
    const origin = server.origins.find(
      (o) => o.enabled && global.plugins?.[o.source]?.enabled,
    );
    if (origin) {
      const [plug, market] = origin.source.split("@");
      const { readdir } = await import("node:fs/promises");
      const base = join(home, "plugins", "cache", market, plug);
      const ver = (await readdir(base))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
        .at(-1);
      const file = await optional(join(base, ver, ".mcp.json"));
      spec = (file?.mcpServers || file)?.[server.name];
    }
  }
  if (!spec || !policies[server.id]) throw Error("host");
  const client = new Client({ name: "eve-company", version: "1.0.0" });
  let transport;
  if (spec.url) {
    const u = new URL(spec.url);
    if (
      u.protocol !== "https:" ||
      u.hostname !== server.endpointHost ||
      u.username ||
      u.password ||
      u.search
    )
      throw Error("unsupported");
    const bound = {
      gmail: "gmailmcp.googleapis.com",
      "google-calendar": "calendarmcp.googleapis.com",
      slack: "mcp.slack.com",
      figma: "mcp.figma.com",
      notion: "mcp.notion.com",
    };
    const token =
      bound[server.id] === u.hostname &&
      process.env[
        "EVE_MCP_" +
          server.id.replace(/[^a-z0-9]/g, "_").toUpperCase() +
          "_TOKEN"
      ];
    transport = new StreamableHTTPClientTransport(u, {
      requestInit: {
        redirect: "error",
        ...(token ? { headers: { Authorization: "Bearer " + token } } : {}),
      },
    });
  } else if (
    ["maestro", "kusto-cloudtest", "kusto-dashboard"].includes(server.id) &&
    typeof spec.command === "string"
  ) {
    const env = { PATH: process.env.PATH, ...spec.env };
    for (const key of spec.env_vars || [])
      if (typeof key === "string" && process.env[key])
        env[key] = process.env[key];
    transport = new StdioClientTransport({
      command: spec.command,
      args: spec.args || [],
      cwd: spec.cwd,
      env,
      stderr: "ignore",
    });
  } else throw Error("host");
  try {
    await client.connect(transport, { timeout: 10000 });
    return { client, spec };
  } catch (e) {
    await client.close().catch(() => {});
    throw e;
  }
}
function reason(e) {
  const m = String(e?.message || "");
  if (["host", "disabled", "unsupported"].includes(m)) return m;
  if (/401|403|unauthori|authenticat|authorization/i.test(m)) return "auth";
  return "unreachable";
}
export const probeData = async () =>
  (await optional(join(libraryDir, "mcp-status.json"))) || {};
export async function probe(server) {
  if (!server.enabled || server.state === "host" || !policies[server.id])
    return { state: !server.enabled ? "disabled" : "host", tools: [] };
  let client;
  try {
    let spec;
    ({ client, spec } = await connection(server));
    const tools = [];
    let cursor;
    do {
      const r = await client.listTools(cursor ? { cursor } : undefined, {
        timeout: 8000,
      });
      for (const t of r.tools) {
        if (
          spec.disabled_tools?.includes(t.name) ||
          (spec.enabled_tools && !spec.enabled_tools.includes(t.name))
        )
          continue;
        tools.push({
          name: t.name,
          ...(Object.values(policies[server.id]).flat().includes(t.name)
            ? {
                description: String(t.description || "").slice(0, 320),
                schema: t.inputSchema,
              }
            : {}),
        });
      }
      cursor = r.nextCursor;
    } while (cursor && tools.length < 1500);
    const needsToken =
      ["gmail", "google-calendar", "slack", "figma", "notion"].includes(
        server.id,
      ) &&
      !process.env[
        "EVE_MCP_" +
          server.id.replace(/[^a-z0-9]/g, "_").toUpperCase() +
          "_TOKEN"
      ];
    return { state: needsToken ? "auth" : "connected", tools };
  } catch (e) {
    return { state: reason(e), tools: [] };
  } finally {
    if (client) await client.close().catch(() => {});
  }
}
export async function probeAll(c = undefined) {
  c ??= await catalog();
  const rows = Object.fromEntries(
    await Promise.all(
      c.mcp.map(async (s) => [
        s.id,
        {
          ...(await probe(s)),
          at: new Date().toISOString(),
          catalogAt: c.syncedAt,
        },
      ]),
    ),
  );
  await save(join(libraryDir, "mcp-status.json"), rows);
  return rows;
}
export async function invoke(owner, id, tool, args) {
  const c = await catalog(),
    s = c.mcp.find((x) => x.id === id),
    status = (await probeData())[id];
  if (
    !s?.enabled ||
    s.state === "host" ||
    !allowed(owner, id, tool) ||
    status?.state !== "connected" ||
    status.catalogAt !== c.syncedAt ||
    !status.tools.some((t) => t.name === tool && t.schema)
  )
    throw Error("此岗位未接通该 MCP 动作");
  if (
    !args ||
    Array.isArray(args) ||
    typeof args !== "object" ||
    JSON.stringify(args).length > 12000
  )
    throw Error("MCP 参数过长或格式不符");
  if (
    tool === "search_openai_docs" &&
    !/^[a-zA-Z0-9 ._/-]{1,100}$/.test(args.query)
  )
    throw Error("只可检索公开技术术语");
  if (tool === "fetch_openai_doc") {
    const u = new URL(args.url);
    if (
      !["developers.openai.com", "platform.openai.com"].includes(u.hostname) ||
      u.protocol !== "https:" ||
      u.username ||
      u.password
    )
      throw Error("仅可读取公开开发文档");
  }
  let client;
  try {
    let spec;
    ({ client, spec } = await connection(s));
    if (
      spec.disabled_tools?.includes(tool) ||
      (spec.enabled_tools && !spec.enabled_tools.includes(tool))
    )
      throw Error("disabled");
    const result = await client.callTool(
      { name: tool, arguments: args },
      undefined,
      { timeout: 15000 },
    );
    if (result.isError) throw Error("tool error");
    await save(join(libraryDir, "verified", id + ".json"), {
      owner,
      tool,
      at: new Date().toISOString(),
      catalogAt: c.syncedAt,
      resultHash: sha(JSON.stringify(result.content || [])),
    });
    return {
      server: id,
      tool,
      text: (result.content || [])
        .filter((x) => x.type === "text")
        .map((x) => x.text)
        .join("\n")
        .slice(0, 9000),
    };
  } catch (e) {
    throw Error("MCP 操作未成功：" + reason(e));
  } finally {
    if (client) await client.close().catch(() => {});
  }
}
