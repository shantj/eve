#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { root, runDir, json } from "../src/files.mjs";
import {
  create,
  run,
  readRun,
  memo,
  requestEvidenceReview,
  learn,
} from "../src/company.mjs";
import { archive, prepare, ship, sync } from "../src/publish.mjs";
import { outcome } from "../src/outcome.mjs";
import { roster } from "../src/roles.mjs";
import { direction } from "../examples/demo.mjs";
import { syncLibrary } from "../src/library.mjs";
import { probeAll } from "../src/staff-mcp.mjs";
import { trainTeam, train } from "../src/academy.mjs";
import { loadSettings } from "../src/desk-settings.mjs";
const help =
  'EVE 数字公司\n  sync-library | study [岗位 [课程ID]]\n  team | board | memo "CEO 决定"\n  new "方向" [--purpose product|trial --market-evidence 用户观察.txt --evidence 技术实测.txt] [--bundle-id <id> --version 1.0 --build 1]\n  goal "方向" [与 new 相同的选项] | outcome <id>\n  run <id> | work <id> | status <id> | learn <id> | demo\n  supplement <id> --source <受测源码摘要> --report <实测报告路径>\n  sign <id> --team <Apple Team ID>\n  prepare <id> --profile <商店资料.json>\n  upload <id> --approve <发布摘要> | submit <id> --approve <发布摘要> | sync <id>';
function status(s) {
  console.log(
    [s.id, s.phase, "v" + s.attempt, s.driver, s.direction].join(" | "),
  );
  if (s.reason) console.log(s.reason);
  if (s.digest)
    console.log("CEO 报告：" + join(runDir(s.id), "release", "CEO.md"));
  if (s.releaseHash)
    console.log(
      "待批准发布摘要：" +
        s.releaseHash +
        "\n清单：" +
        join(s.submission, "manifest.json"),
    );
  if (s.storeStatus) console.log(s.storeStatus);
}
async function main() {
  const {
    positionals: [cmd, ...args],
    values: v,
  } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      [
        "bundle-id",
        "version",
        "build",
        "team",
        "profile",
        "approve",
        "report",
        "source",
        "purpose",
        "surface",
        "market-evidence",
        "evidence",
      ].map((k) => [k, { type: "string" }]),
    ),
  });
  const id = args[0];
  switch (cmd) {
    case "sync-library": {
      const c = await syncLibrary();
      await probeAll(c);
      console.log(
        c.skills.length + " 项技能；" + c.mcp.length + " 个 MCP 来源。",
      );
      return;
    }
    case "study": {
      await loadSettings();
      const r = id ? await train(id, args[1]) : await trainTeam();
      console.log(JSON.stringify(r, null, 2));
      if (Object.values(r).some((x) => x?.error)) process.exitCode = 2;
      return;
    }
    case undefined:
    case "help":
      return console.log(help);
    case "team":
      for (const [k, r] of Object.entries(roster))
        console.log(k + " | " + r.name + " | " + r.owns);
      return;
    case "board": {
      let list = [];
      try {
        list = await readdir(root, { withFileTypes: true });
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      for (const d of list.filter(
        (x) => x.isDirectory() && /^[a-z0-9][a-z0-9-]{0,80}$/.test(x.name),
      ))
        status(await readRun(d.name));
      return;
    }
    case "work": {
      const s = await readRun(id);
      status(s);
      for (const [employee, r] of Object.entries(roster)) {
        const dir = join(runDir(id), "employees", employee);
        let tasks = [];
        try {
          tasks = await readdir(dir);
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
        for (const task of tasks) {
          let delivery;
          try {
            delivery = await json(join(dir, task, "delivery.json"));
          } catch (e) {
            if (e.code !== "ENOENT") throw e;
          }
          let state = "已派单";
          if (!delivery) {
            try {
              await json(join(dir, task, "last-error.json"));
              state = "需重试";
            } catch (e) {
              if (e.code !== "ENOENT") throw e;
            }
          }
          console.log(
            r.name +
              " | " +
              task +
              " | " +
              (delivery ? "已交付 · " + delivery.model : state),
          );
        }
      }
      return;
    }
    case "memo":
      return console.log(await memo(args.join(" ")));
    case "goal":
    case "new": {
      const s = await create(
        args.join(" "),
        "model",
        Object.fromEntries(
          [
            ["bundleId", v["bundle-id"]],
            ["version", v.version],
            ["buildNumber", v.build],
          ].filter(([, x]) => x),
        ),
        [],
        "",
        {
          surface: v.surface || "new-ios",
          purpose: v.purpose || "product",
          evidence: v.evidence ? await readFile(v.evidence, "utf8") : "",
          marketEvidence: v["market-evidence"]
            ? await readFile(v["market-evidence"], "utf8")
            : "",
        },
      );
      status(s);
      if (cmd === "goal") {
        const done = await run(s.id);
        console.log(JSON.stringify(await outcome(done), null, 2));
        if (["blocked", "product_hold"].includes(done.phase))
          process.exitCode = 2;
      } else console.log("续跑：npm start -- run " + s.id);
      return;
    }
    case "demo":
    case "run": {
      const s = await run(
        cmd === "demo" ? (await create(direction, "demo")).id : id,
      );
      status(s);
      if (["blocked", "product_hold"].includes(s.phase)) process.exitCode = 2;
      return;
    }
    case "outcome":
      return console.log(
        JSON.stringify(await outcome(await readRun(id)), null, 2),
      );
    case "status":
      return status(await readRun(id));
    case "learn": {
      const report = await learn(id);
      console.log(JSON.stringify(report, null, 2));
      if (!report.complete) process.exitCode = 2;
      return;
    }
    case "supplement":
      if (!v.source || !v.report) throw Error("需要受测源码摘要和实测报告路径");
      await requestEvidenceReview(
        id,
        v.source,
        await readFile(v.report, "utf8"),
      );
      return status(await run(id));
    case "sign":
      return status(await archive(id, v.team));
    case "prepare":
      return status(await prepare(id, v.profile));
    case "upload":
    case "submit":
      return status(await ship(id, cmd, v.approve));
    case "sync":
      return status(await sync(id));
    default:
      throw Error(help);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
