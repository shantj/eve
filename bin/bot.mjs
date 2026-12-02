#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import {
  registerRepository,
  repositories,
  inspectRepository,
} from "../src/repository.mjs";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { lockState } from "../src/files.mjs";
import { botDir } from "../src/bot-office.mjs";
import {
  missionView,
  missionSummaries,
  replyToMission,
} from "../src/mission-result.mjs";
import {
  readBot,
  registerBot,
  listBots,
  seedTeam,
  setBot,
  createMission,
} from "../src/bot-office.mjs";
import { botService } from "../src/bot-service.mjs";
import { serveBot } from "../src/bot-worker.mjs";
import { loadSettings } from "../src/desk-settings.mjs";
const [cmd, id, ...args] = process.argv.slice(2);
// A plain CLI submission must make progress even without an open desk or terminal workers.
async function startDetached(id) {
  const dir = join(botDir(id), "worker"),
    online = async () => {
      const l = await lockState(dir);
      return l?.pid && !l.dead;
    };
  if (await online()) return;
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "serve", id],
    { detached: true, stdio: "ignore" },
  );
  let error;
  child.once("error", (e) => (error = e));
  child.unref();
  for (let i = 0; i < 80; i++) {
    if (await online()) return;
    if (error) throw error;
    await delay(75);
  }
  throw Error("工单已保存，但员工未上线，可用 start " + id + " 接手");
}
let out;
try {
  switch (cmd) {
    case "inspect-repo":
      out = await inspectRepository(id);
      break;
    case "register-repo":
      out = await registerRepository(JSON.parse(await readFile(id, "utf8")));
      break;
    case "repos":
      out = await repositories();
      break;
    case "seed":
      await seedTeam();
      out = await listBots();
      break;
    case "list":
      out = await listBots();
      break;
    case "create":
      out = await registerBot(JSON.parse(id));
      break;
    case "configure":
      out = await setBot(id, JSON.parse(args[0]));
      break;
    case "serve":
    case "start": {
      await readBot(id);
      await loadSettings();
      if (cmd === "start" && !process.send) await setBot(id, { enabled: true });
      const controller = new AbortController();
      for (const name of ["SIGTERM", "SIGINT", "disconnect"])
        process.once(name, () => controller.abort());
      const { nativeIntake } = await import("../src/bot-intake.mjs");
      const intake = nativeIntake(
        process.send && process.env.EVE_DESK_ROUTES === "1"
          ? (id) =>
              new Promise((resolve, reject) =>
                process.send({ type: "native-ready", project: id }, (e) =>
                  e ? reject(e) : resolve(),
                ),
              )
          : null,
      );
      const announced = new Set(),
        ownTeam = process.send ? null : botService();
      intake.team = async (s) => {
        if (announced.has(s.id)) return;
        if (process.send)
          await new Promise((ok, no) =>
            process.send({ type: "team-ready", mission: s.id }, (e) =>
              e ? no(e) : ok(),
            ),
          );
        else
          for (const peer of s.members.filter((p) => p !== id))
            await ownTeam.ensure(peer);
        announced.add(s.id);
      };
      try {
        await serveBot(id, {
          intake,
          signal: controller.signal,
          otherStep: (await import("../src/bot-native.mjs")).nativeStep,
        });
      } finally {
        intake.close();
        ownTeam?.close();
      }
      if (process.connected) process.disconnect();
      break;
    }
    case "stop":
      out = await setBot(id, { enabled: false });
      break;
    case "goal":
      out = await createMission(
        id?.trimStart().startsWith("{")
          ? JSON.parse(id)
          : { goal: [id, ...args].join(" ") },
      );
      await Promise.all(out.members.map(startDetached));
      break;
    case "goals":
      out = await missionSummaries();
      break;
    case "artifact": {
      const { missionArtifact } = await import("../src/mission-result.mjs");
      const { data } = await missionArtifact(id);
      process.stdout.write(data);
      break;
    }
    case "status":
      out = await missionView(id);
      break;
    case "answer":
      out = await replyToMission(
        id,
        args[0] === "--ticket"
          ? { ticket: args[1], kind: args[2], answer: args.slice(3).join(" ") }
          : { answer: args.join(" ") },
        async (id) => {
          await loadSettings();
          await (await import("../src/company.mjs")).run(id);
        },
      );
      break;
    default:
      console.log(
        "eve bot: inspect-repo <本机路径> | register-repo <profile.json> | repos | seed | list | create <JSON> | configure <id> <JSON> | start <id> | stop <id> | goal <目标文字或 JSON> | goals | status <id> | artifact <id> | answer <id> <text>",
      );
  }
  if (out) console.log(JSON.stringify(out, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
