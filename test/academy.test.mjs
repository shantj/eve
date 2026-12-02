import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  readFile,
  symlink,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const tmp = await mkdtemp(join(tmpdir(), "eve-campus-"));
process.env.EVE_HOME = join(tmp, "eve", "runs");
process.env.EVE_CODEX_SOURCE = join(tmp, "codex");
const { catalog, libraryDir, readLesson, syncLibrary } = await import(
  "../src/library.mjs"
);
const { train, studies, libraryContext } = await import("../src/academy.mjs");
const { useLibrary } = await import("../src/worker-tools.mjs");
const { invoke, allowed } = await import("../src/staff-mcp.mjs");
const put = async (p, x) => {
  await mkdir(join(p, ".."), { recursive: true });
  await writeFile(p, x);
};
test("installed sources, disabled plugins, private snapshots, authentic coursework and scoped worker tools", async (t) => {
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const home = process.env.EVE_CODEX_SOURCE,
    user = join(tmp, "user"),
    workspace = join(tmp, "workspace");
  const opts = {
    home,
    user,
    workspace,
    host: { artifact_session: ["edit_artifact"] },
  };
  const text =
    "---\nname: axe\ndescription: Inspect the accessibility tree\n---\nRead the tree before tapping any button. See [states](references/states.md).";
  const folder = join(user, ".agents", "skills", "axe");
  await put(join(folder, "SKILL.md"), text);
  await put(
    join(folder, "references", "states.md"),
    "Verify the destination label.",
  );
  await put(join(folder, ".env"), "NEVER-COPY-AUTH");
  await symlink(join(folder, ".env"), join(folder, "secret.md"));
  const plugin = join(
    home,
    "plugins/cache/market/sample/2/skills/axe/SKILL.md",
  );
  await put(plugin, text);
  await put(
    join(home, "config.toml"),
    '[plugins."sample@market"]\nenabled = false\n[mcp_servers.maestro]\ncommand = "maestro"\nenabled = false\n[mcp_servers.maestro.env]\nKEY = "NEVER-COPY-AUTH"\n',
  );
  const c = await syncLibrary(opts);
  assert.equal(c.skills.length, 2);
  const active = c.skills.find((s) => s.enabled);
  assert.equal(active.id, "agents:axe");
  assert.notEqual(active.file, join(folder, "SKILL.md"));
  assert.equal(c.mcp.find((s) => s.id === "artifact-session").state, "host");
  assert.equal(c.mcp.find((s) => s.id === "maestro").state, "disabled");
  assert.ok(
    !(await readFile(join(libraryDir, "catalog.json"), "utf8")).includes(
      "NEVER-COPY-AUTH",
    ),
  );
  await assert.rejects(readLesson(active, "secret.md"));
  await assert.rejects(readLesson(active, "../private.md"));
  await rm(folder, { recursive: true });
  assert.match(
    (await readLesson(active, "references/states.md")).text,
    /destination/,
  );
  await assert.rejects(readLesson(c.skills.find((s) => !s.enabled)));
  const assignment =
    (quote) =>
    async ({ inputs }) => ({
      work: inputs.lessons.map((l) => ({
        id: l.id,
        quote,
        when: "用户操作",
        example: "核对结果标签",
        check: "先检查可访问性树",
        limit: "无设备操作",
      })),
    });
  await assert.rejects(
    train("qa", null, { agent: assignment("not in source") }),
  );
  assert.deepEqual(await studies("qa", c), []);
  await train("qa", null, {
    agent: assignment("Read the tree before tapping"),
  });
  assert.equal((await studies("qa", c)).length, 1);
  assert.equal(
    (await train("qa", null, { agent: () => assert.fail("重复学习") })).length,
    1,
  );
  assert.deepEqual(await studies("ios", c), []);
  const library = await libraryContext("qa", "acceptance", {
    ceoDirection: "AXe",
  });
  assert.ok(library.training.some((x) => x.id === "agents:axe"));
  assert.equal(library.skills.length, 1);
  const task = {
      job: "acceptance",
      employeeId: "qa",
      instructions: "verify",
      inputs: { ceoDirection: "AXe", employeeContext: { library } },
    },
    cache = join(tmp, "work");
  let calls = 0;
  const ask = async () => ({
    output: {
      requests:
        ++calls === 1
          ? [
              {
                type: "skill",
                id: "agents:axe",
                resource: "references/states.md",
                arguments: "{}",
              },
              {
                type: "mcp",
                id: "maestro",
                resource: "run_flow",
                arguments: "{}",
              },
            ]
          : [],
    },
  });
  const trace = await useLibrary(task, cache, ask, {
    call: () => assert.fail("not routed"),
  });
  assert.deepEqual(
    trace.results.map((r) => r.status),
    ["read", "unavailable"],
  );
  assert.equal(
    (await useLibrary(task, cache, () => assert.fail("cached proof")))
      .fingerprint,
    trace.fingerprint,
  );
  assert.equal(allowed("ops", "maestro", "cheat_sheet"), false);
  await assert.rejects(invoke("qa", "maestro", "run_flow", {}));
  await put(join(folder, "SKILL.md"), text + "\nUpdating the curriculum.");
  const newer = await syncLibrary(opts);
  assert.notEqual(
    newer.skills.find((s) => s.enabled).packageHash,
    active.packageHash,
  );
  assert.deepEqual(await studies("qa", newer), []);
  assert.equal(
    (await readLesson(active, "references/states.md")).text,
    "Verify the destination label.",
  );
});
