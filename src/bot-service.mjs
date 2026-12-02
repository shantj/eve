import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { lockState } from "./files.mjs";
import {
  botDir,
  readBot,
  listBots,
  readMission,
  missions,
  setBot,
} from "./bot-office.mjs";
const cli = fileURLToPath(new URL("../bin/bot.mjs", import.meta.url));
// A desk owns only the children it started; an independently started CLI bot keeps its own lease.
export function botService(onProject) {
  const children = new Map(),
    wanted = new Set();
  let timer,
    closed = false;
  async function ensure(id) {
    const p = await readBot(id);
    if (closed)
      throw Object.assign(Error("工作台正在关闭，此工单将在恢复后继续"), {
        retryable: true,
      });
    if (!p.enabled) return false;
    wanted.add(id);
    const lock = await lockState(join(botDir(id), "worker"));
    if (closed || children.has(id) || (lock && !lock.dead)) return true;
    const child = fork(cli, ["start", id], {
      execArgv: [],
      env: { ...process.env, EVE_DESK_ROUTES: onProject ? "1" : "" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    children.set(id, child);
    child.on("message", (m) => {
      if (m?.type === "native-ready" && /^app-[a-f0-9-]{36}$/.test(m.project))
        onProject?.(m.project);
      if (m?.type === "team-ready" && /^g-[a-f0-9-]{36}$/.test(m.mission))
        void readMission(m.mission)
          .then(async (s) => {
            if (
              s.lead !== id ||
              !s.staffing?.assigned ||
              !["working", "ios"].includes(s.phase)
            )
              return;
            await Promise.all(s.members.filter((p) => p !== id).map(ensure));
          })
          .catch((e) => console.error("组队调度：" + e.message));
    });
    const gone = () => {
      if (children.get(id) === child) children.delete(id);
    };
    child.once("exit", gone);
    child.once("error", gone);
    maintain();
    return true;
  }
  async function start(id) {
    await setBot(id, { enabled: true, standby: true });
    return ensure(id);
  }
  async function stop(id) {
    wanted.delete(id);
    await setBot(id, { enabled: false, standby: false });
    children.get(id)?.kill("SIGTERM");
  }
  async function recover() {
    for (const p of await listBots())
      if (p.enabled && p.standby) wanted.add(p.id);
    for (const id of await missions()) {
      const s = await readMission(id);
      if (s.phase === "ios" && !s.nativeProject) wanted.add(s.lead);
      if (s.phase === "working") s.members.forEach((x) => wanted.add(x));
    }
    await Promise.all([...wanted].map(ensure));
    maintain();
  }
  function maintain() {
    if (!timer && !closed) {
      timer = setInterval(() => {
        for (const id of wanted)
          void ensure(id).catch((e) => console.error(e.message));
      }, 3500);
      timer.unref();
    }
  }
  function close() {
    closed = true;
    clearInterval(timer);
    for (const child of children.values()) child.kill("SIGTERM");
  }
  return {
    start,
    stop,
    ensure,
    recover,
    close,
    get stopped() {
      return closed;
    },
  };
}
