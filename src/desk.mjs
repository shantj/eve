import {
  roomView,
  postToRoom,
  decideInRoom,
  roomService,
} from "./project-room.mjs";
import { assignments } from "./project-tasks.mjs";
import {
  repositories,
  registerRepository,
  inspectRepository,
  hostFrame,
} from "./repository.mjs";
import {
  missionView,
  missionSummaries,
  missionArtifact,
  replyToMission,
} from "./mission-result.mjs";
import { botService } from "./bot-service.mjs";
import {
  listBots,
  attachmentBytes,
  registerBot,
  setBot,
  seedTeam,
  createMission,
  readMission,
  missionHost,
  candidateText,
  readBot,
} from "./bot-office.mjs";
import { botMemory } from "./bot-worker.mjs";
import { handoffs as terminal, goalLoop, loopState } from "./goal-loop.mjs";
import { outcome } from "./outcome.mjs";
import { recordImpact } from "./impact.mjs";
import { createServer } from "node:http";
import { readFile, readdir, stat, realpath } from "node:fs/promises";
import { join, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { root, runDir, json, save, lockState, sha } from "./files.mjs";
import {
  create,
  run,
  readRun,
  memo,
  evidenceDir,
  reviewedSource,
  canRecheckArtwork,
  recheckArtwork,
  requestFitReview,
  requestEvidenceReview,
  pendingObservation,
  learn,
} from "./company.mjs";
import { profile, milestones } from "./employee-memory.mjs";
import { academyBoard, train, trainTeam } from "./academy.mjs";
import { syncLibrary } from "./library.mjs";
import { probeAll } from "./staff-mcp.mjs";
import { archive, prepare, ship, sync } from "./publish.mjs";
import { roster } from "./roles.mjs";
import { direction } from "../examples/demo.mjs";
import { settings, setSettings } from "./desk-settings.mjs";
import { account, publicAccount, saveAccount } from "./release-account.mjs";
import { mailWatcher, mailStatus } from "./mail-watch.mjs";
import { correspondence } from "./review-mail.mjs";
import { uploadLimit } from "./attachments.mjs";
import { readDeviceGate, confirmDeviceGate } from "./device-gate.mjs";
const web = fileURLToPath(new URL("../web/", import.meta.url));
const assets = {
  "/": ["index.html", "text/html"],
  "/style.css": ["style.css", "text/css"],
  "/room.js": ["room.js", "text/javascript"],
  "/bots.js": ["bots.js", "text/javascript"],
  "/app.js": ["app.js", "text/javascript"],
  "/office.svg": ["office.svg", "image/svg+xml"],
  "/mark.svg": ["mark.svg", "image/svg+xml"],
};
const err = (code, message) => Object.assign(Error(message), { status: code });
async function ls(path) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
async function optional(path) {
  try {
    return await json(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
// Observations on a historical build are visible but never used by approval or integration.
async function retrospectives(dir) {
  const rows = [];
  for (const e of await ls(join(dir, "evidence"))) {
    if (!e.isDirectory() || !/^v[1-9]\d*$/.test(e.name)) continue;
    const r = await optional(
      join(dir, "evidence", e.name, "retrospective.json"),
    );
    if (r?.type === "retrospective" && e.name === "v" + r.round) rows.push(r);
  }
  return rows.sort((a, b) => a.round - b.round);
}
async function body(req, multipart = false) {
  let size = 0;
  const chunks = [];
  for await (const b of req) {
    size += b.length;
    if (size > (multipart ? uploadLimit + 64000 : 64000))
      throw err(413, multipart ? "附件合计不能超过 10 MB" : "输入内容过长");
    chunks.push(b);
  }
  const bytes = Buffer.concat(chunks);
  if (multipart) {
    const form = await new Response(bytes, {
      headers: { "Content-Type": req.headers["content-type"] },
    }).formData();
    return {
      ...Object.fromEntries(
        [
          "direction",
          "goal",
          "lead",
          "format",
          "repository",
          "bundleId",
          "version",
          "buildNumber",
          "deviceRequirement",
          "displayName",
          "purpose",
          "evidence",
          "marketEvidence",
          "autoDispatch",
          "botTeam",
          "surface",
        ]
          .filter((k) => form.has(k))
          .map((k) => [k, form.get(k)]),
      ),
      ...(form.has("members") || form.get("staffing") === "manual"
        ? { members: form.getAll("members") }
        : {}),
      files: form
        .getAll("attachments")
        .filter((f) => typeof f !== "string" && f.name),
    };
  }
  const v = JSON.parse(bytes.toString() || "{}");
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw err(400, "请求格式错误");
  return v;
}
const text = (v, max = 4000) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
async function contained(base, path) {
  const actual = await realpath(path);
  if (!actual.startsWith((await realpath(base)) + sep))
    throw err(404, "找不到文件");
  return actual;
}
export function deskServer({
  execute = run,
  watcher = mailWatcher(),
  retryMs,
} = {}) {
  const office = botService((id) => loop.wake(id));
  const conversations = roomService(office);
  const work = (id, opts) => execute(id, { ...opts, service: office });
  const running = new Map(),
    startedAt = new Date().toISOString();
  const loop = goalLoop({
    read: readRun,
    execute: work,
    running,
    retryMs,
    reflect: (id) => learn(id, undefined, office),
  });
  let academyBusy = false;
  function launch(id, kind, fn) {
    if (running.has(id)) throw err(409, "项目正在执行");
    running.set(id, kind);
    const file = join(runDir(id), "desk-job.json");
    void (async () => {
      try {
        await save(file, { kind, started: new Date().toISOString() });
        await fn();
        await save(file, { kind, finished: new Date().toISOString() });
      } catch (e) {
        await save(file, {
          kind,
          error: String(e.message).slice(0, 2000),
          finished: new Date().toISOString(),
        });
      } finally {
        running.delete(id);
      }
    })().catch(() => running.delete(id));
    return { id, accepted: true };
  }
  async function summary(s) {
    const dir = runDir(s.id);
    const automation = s.autoDispatch ? await loopState(s.id) : null;
    const job = await optional(join(dir, "desk-job.json"));
    const owner = await lockState(dir),
      locked = Boolean(owner && !owner.dead),
      stale = owner?.dead;
    return {
      id: s.id,
      title: s.spec?.title || s.direction,
      direction: s.direction,
      driver: s.driver,
      purpose: s.purpose || (s.driver === "demo" ? "trial" : "product"),
      phase: s.phase,
      attempt: s.attempt,
      date:
        s.history.at(-1)?.at ||
        (await stat(join(dir, "state.json"))).birthtime.toISOString(),
      reason: s.reason,
      autoDispatch: !!s.autoDispatch,
      automation,
      identity: s.identity,
      botTeam: s.botTeam,
      canRecheckArtwork: canRecheckArtwork(s),
      busy: running.get(s.id) || (locked ? "external" : ""),
      error:
        automation?.error ||
        (stale
          ? "上次执行已中断。点击继续执行可从已保存的阶段恢复。"
          : job?.error),
    };
  }
  async function list() {
    const dirs = (await ls(root)).filter(
      (d) => d.isDirectory() && /^[a-z0-9][a-z0-9-]{0,80}$/.test(d.name),
    );
    const items = await Promise.all(
      dirs.map(async (d) => {
        const s = await optional(join(root, d.name, "state.json"));
        return s ? summary(s) : null;
      }),
    );
    return items.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
  }
  const server = createServer(async (req, res) => {
    const send = (code, data, type = "application/json") => {
      res.writeHead(code, {
        "Content-Type":
          type +
          (type.startsWith("text/") || type === "application/json"
            ? "; charset=utf-8"
            : ""),
      });
      res.end(type === "application/json" ? JSON.stringify(data) : data);
    };
    try {
      const port = req.socket.localPort,
        host = req.headers.host;
      if (!["127.0.0.1:" + port, "localhost:" + port].includes(host))
        throw err(403, "仅允许本机访问");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      const path = new URL(req.url, "http://" + host).pathname;
      const room = path.match(
        /^\/api\/rooms\/([a-z0-9][a-z0-9-]{0,80})(?:\/(decision))?$/,
      );
      if (req.method === "GET" && room && !room[2])
        return send(200, await roomView(room[1]));
      if (req.method === "GET" && path === "/api/academy")
        return send(200, await academyBoard());
      const person = path.match(new RegExp("^/api/people/([a-z]+)$"));
      if (req.method === "GET" && person && Object.hasOwn(roster, person[1]))
        return send(200, await profile(person[1]));
      if (req.method === "GET" && Object.hasOwn(assets, path)) {
        const [name, type] = assets[path];
        return send(200, await readFile(join(web, name)), type);
      }
      if (req.method === "GET" && path === "/api/health")
        return send(200, { app: "eve-desk", startedAt });
      if (
        req.method === "GET" &&
        ["/api/repositories/example", "/api/repositories/ios-example"].includes(
          path,
        )
      ) {
        const name = path.endsWith("/ios-example")
          ? "ios-repository-profile.json"
          : "repository-profile.json";
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="' + name + '"',
        );
        return send(
          200,
          JSON.parse(
            await readFile(
              new URL("../examples/" + name, import.meta.url),
              "utf8",
            ),
          ),
        );
      }
      if (req.method === "GET" && path === "/api/desk") {
        const decisions = await Promise.all(
          (await ls(join(dirname(root), "board")))
            .filter((d) => d.isFile() && d.name.endsWith(".json"))
            .map((d) => json(join(dirname(root), "board", d.name))),
        );
        const projects = await list();
        const working = (
          await Promise.all(
            projects
              .filter((p) => p.busy)
              .map(async (p) =>
                (await assignments(p.id))
                  .filter((t) => t.state === "assigned")
                  .map((t) => ({ owner: t.owner, kind: t.kind, id: p.id })),
              ),
          )
        ).flat();
        return send(200, {
          app: "eve-desk",
          startedAt,
          working,
          projects,
          bots: await listBots(),
          missions: await missionSummaries(),
          repositories: await repositories(),
          roster,
          settings: settings(),
          releaseAccount: publicAccount(await account()),
          reviewMailbox: await mailStatus(),
          decisions: decisions.sort((a, b) => b.date.localeCompare(a.date)),
        });
      }
      const mission = path.match(
          /^\/api\/missions\/([a-z0-9-]+)(?:\/(answer|artifact))?$/,
        ),
        bot = path.match(
          /^\/api\/bots\/([a-z0-9-]+)(?:\/(start|stop|configure))?$/,
        );
      if (req.method === "GET") {
        const frame = path.match(
          new RegExp("^/api/missions/([a-z0-9-]+)/frames/([a-f0-9]{64})$"),
        );
        if (frame) {
          const s = await readMission(frame[1]);
          const f = s.verification?.checks
            ?.flatMap((t) => t.frames || [])
            .find((f) => f.hash === frame[2]);
          if (
            !s.needsHostWalks ||
            !f ||
            s.verification.source !== s.candidate?.source
          )
            throw err(404, "找不到本版走查画面");
          return send(
            200,
            await hostFrame(s, await missionHost(s), await candidateText(s), f),
            "image/png",
          );
        }
        const attachment = path.match(
          /^\/api\/missions\/([a-z0-9-]+)\/attachments\/([-a-f0-9]{36})$/,
        );
        if (attachment) {
          const s = await readMission(attachment[1]);
          const bytes = await attachmentBytes(s, attachment[2]);
          res.setHeader(
            "Content-Disposition",
            "attachment; filename*=UTF-8''" +
              encodeURIComponent(
                s.attachments.find((f) => f.id === attachment[2]).name,
              ).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16)),
          );
          return send(200, bytes, "application/octet-stream");
        }
        if (path === "/api/bots") return send(200, await listBots());
        if (path === "/api/missions")
          return send(200, await missionSummaries());
        if (bot && !bot[2])
          return send(200, {
            profile: await readBot(bot[1]),
            memory: await botMemory(bot[1]),
          });
        if (mission) {
          if (!mission[2])
            return send(200, await missionView(mission[1], summary));
          if (mission[2] === "artifact") {
            const { data, type, extension } = await missionArtifact(mission[1]);
            res.setHeader(
              "Content-Disposition",
              'attachment; filename="' + mission[1] + extension + '"',
            );
            return send(200, data, type);
          }
        }
      }
      const m = path.match(
        /^\/api\/projects\/([a-z0-9][a-z0-9-]{0,80})(?:\/(.*))?$/,
      );
      let s, dir, sub;
      if (m) {
        s = await readRun(m[1]);
        dir = runDir(s.id);
        sub = m[2] || "";
      }
      if (req.method === "GET" && s) {
        if (!sub)
          return send(200, {
            ...(await summary(s)),
            outcome: await outcome(
              s,
              s.autoDispatch ? await loopState(s.id) : null,
            ),
            tasks: await assignments(s.id),
            history: s.history,
            checks: s.evidence?.checks || [],
            device: s.evidence?.device,
            hasReport: Boolean(s.digest),
            projectDir: dir,
            attachments: s.attachments || [],
            repository: s.pull?.repo,
            qa: s.qa?.assessment,
            approval: s.approval?.assessment,
            listing: s.listing,
            reviews: s.reviews,
            comments: await correspondence(dir),
            design: s.design?.art
              ? { concept: s.design.art.concept, layout: s.design.layout }
              : null,
            releaseHash: s.releaseHash,
            sourceDigest: s.digest,
            deviceGate: await readDeviceGate(s.id),
            productFit: s.fit,
            discussions: s.discussions || [],
            learning: await optional(join(dir, "experience", "review.json")),
            canLearn: s.driver === "model" && milestones.includes(s.phase),
            walkthroughs: s.walks || [],
            observationRequest: pendingObservation(s),
            retrospectives: await retrospectives(dir),
            productFeedback: s.fitIntake?.feedback,
            storeStatus: s.storeStatus,
          });
        const attachment = sub.match(/^attachments\/([a-f0-9-]{36})$/);
        if (attachment) {
          const item = s.attachments?.find((f) => f.id === attachment[1]);
          if (!item) throw err(404, "找不到此项目的附件");
          const bytes = await readFile(
            await contained(dir, join(dir, "attachments", item.id)),
          );
          res.setHeader(
            "Content-Disposition",
            "attachment; filename*=UTF-8''" +
              encodeURIComponent(item.name).replace(
                /['()*]/g,
                (c) => "%" + c.charCodeAt(0).toString(16),
              ),
          );
          return send(200, bytes, "application/octet-stream");
        }
        const t = sub.match(/^tasks\/([a-z]+)\/([A-Za-z0-9-]+)$/);
        const art = sub.match(/^design\/(icon|illustration)$/);
        if (art && s.design?.art)
          return send(
            200,
            await readFile(
              await contained(dir, join(dir, "design", art[1] + ".png")),
            ),
            "image/png",
          );
        if (t && Object.hasOwn(roster, t[1])) {
          const base = join(dir, "employees", t[1], t[2]);
          const a = await json(
            await contained(dir, join(base, "assignment.json")),
          );
          const r = await optional(join(base, "delivery.json"));
          return send(200, {
            input: a.inputs,
            output: r?.output,
            experienceUse: r?.experienceUse || [],
            toolUse:
              (await optional(join(base, "tool-trace.json")))?.results.map(
                (x) => ({
                  type: x.type,
                  id: x.id,
                  resource: x.resource,
                  status: x.status,
                  hash: x.hash,
                }),
              ) || [],
          });
        }
        if (sub === "report" && s.digest)
          return send(
            200,
            (s.phase === "product_hold"
              ? "产品待返工。以下为历史工程签核，不构成产品或发布验收。\n\n"
              : "") +
              (await readFile(
                await contained(dir, join(dir, "release", "CEO.md")),
                "utf8",
              )),
            "text/plain",
          );
        if (sub === "source" && s.digest) {
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="' + s.id + '-source.zip"',
          );
          return send(200, await reviewedSource(s), "application/zip");
        }
        if (sub === "manifest" && s.submission)
          return send(
            200,
            await json(
              await contained(dir, join(s.submission, "manifest.json")),
            ),
          );
        const frame = sub.match(/^walk-frames\/(\d+)\/(\d+)\/(\d+)$/);
        if (frame) {
          const w = s.walks?.find(
            (w) =>
              w.round === Number(frame[1]) &&
              (w.revision || 0) === Number(frame[2]),
          );
          const frames = w && [
            ...w.cases.flatMap((c) => c.frames || []),
            ...(w.journey?.profiles || []).flatMap((p) =>
              p.journeys.flatMap((j) => j.frames),
            ),
          ];
          const f = frames?.[Number(frame[3])];
          if (!f) throw err(404, "找不到此版步骤截图");
          const path = join(dir, "evidence", "v" + w.round);
          const bytes = await readFile(
            await contained(path, join(path, f.screenshot)),
          );
          if (sha(bytes) !== f.imageHash) throw err(409, "走查截图已改变");
          return send(200, bytes, "image/png");
        }
        const walkShot = sub.match(/^(walk-shots|retro-shots)\/(\d+)\/(\d+)$/);
        if (walkShot) {
          const rows =
            walkShot[1] === "retro-shots" ? await retrospectives(dir) : s.walks;
          const w = rows?.findLast((w) => w.round === Number(walkShot[2])),
            c = w?.cases?.[Number(walkShot[3])];
          if (!c) throw err(404, "找不到该轮走查截图");
          const path = join(dir, "evidence", "v" + w.round);
          const bytes = await readFile(
            await contained(path, join(path, c.screenshot)),
          );
          if (sha(bytes) !== c.imageHash) throw err(409, "走查截图已改变");
          return send(200, bytes, "image/png");
        }
        const shot = sub.match(/^shots\/(\d+)$/);
        if (shot) {
          const c = s.evidence?.checks?.[Number(shot[1])];
          if (c)
            return send(
              200,
              await readFile(
                await contained(
                  evidenceDir(s),
                  join(evidenceDir(s), c.screenshot),
                ),
              ),
              "image/png",
            );
        }
        const diff = sub.match(/^diff\/(ui|core)$/);
        if (diff && s.pull?.prs?.[diff[1]])
          return send(200, s.pull.prs[diff[1]].diff, "text/plain");
      }
      if (req.method === "POST") {
        const type = req.headers["content-type"]?.split(";")[0];
        const multipart =
          ["/api/projects", "/api/missions"].includes(path) &&
          type === "multipart/form-data";
        if (
          req.headers.origin !== "http://" + host ||
          req.headers["x-eve-desk"] !== "1" ||
          (!multipart && type !== "application/json")
        )
          throw err(403, "请在本机工作台内操作");
        const b = await body(req, multipart);
        if (room) {
          const result = room[2]
            ? await decideInRoom(room[1], b)
            : await postToRoom(room[1], b);
          conversations.wake();
          return send(202, result || { ok: true });
        }
        if (path === "/api/repositories/inspect")
          return send(200, await inspectRepository(b.dir));
        if (path === "/api/repositories")
          return send(201, await registerRepository(b));
        if (path === "/api/bots/seed") {
          await seedTeam();
          return send(201, await listBots());
        }
        if (path === "/api/bots") return send(201, await registerBot(b));
        if (bot && bot[2]) {
          if (bot[2] === "configure") {
            const { model, effort, skills } = b;
            return send(
              200,
              await setBot(
                bot[1],
                Object.fromEntries(
                  Object.entries({ model, effort, skills }).filter(
                    ([, v]) => v !== undefined,
                  ),
                ),
              ),
            );
          }
          await office[bot[2]](bot[1]);
          return send(202, { accepted: true });
        }
        if (path === "/api/missions" || mission?.[2] === "answer") {
          const state = mission
            ? await replyToMission(mission[1], b, (id) => loop.resume(id))
            : await createMission(b);
          if (state.phase === "working")
            await Promise.all(state.members.map((id) => office.ensure(id)));
          return send(201, { id: state.id });
        }
        if (["/api/academy/sync", "/api/academy/study"].includes(path)) {
          if (academyBusy || running.size)
            throw err(409, "请等当前任务结束后再同步或安排学习");
          academyBusy = true;
          try {
            if (path.endsWith("/sync")) {
              const c = await syncLibrary();
              await probeAll(c);
              return send(200, {
                skills: c.skills.length,
                servers: c.mcp.length,
              });
            }
            return send(
              200,
              b.owner
                ? await train(b.owner, b.course || null)
                : await trainTeam(),
            );
          } finally {
            academyBusy = false;
          }
        }
        if (path === "/api/stop") {
          if (academyBusy || running.size || watcher.busy)
            throw err(409, "项目或邮箱检查运行中，请完成后再停止服务。");
          send(200, { stopped: true });
          server.close();
          return;
        }
        if (path === "/api/settings") {
          if (
            academyBusy ||
            running.size ||
            (await listBots()).some((b) => b.online)
          )
            throw err(409, "请先停止在线 Bot 并等待项目结束，再修改模型连接。");
          return send(200, await setSettings(b));
        }
        if (path === "/api/release-account") {
          if (academyBusy || running.size || watcher.busy)
            throw err(409, "项目或邮箱检查运行中，请稍后保存账号");
          const c = await saveAccount(b);
          if (c.enabled) void watcher.check().catch(() => {});
          return send(200, c);
        }
        if (
          path === "/api/review-mail/test" ||
          path === "/api/review-mail/check"
        ) {
          const result = await watcher.check(path.endsWith("/test"));
          return send(result.error ? 400 : 200, result);
        }
        if (path === "/api/decisions")
          return send(201, await memo(text(b.text)));
        if (path === "/api/projects") {
          const driver = b.demo === true ? "demo" : "model";
          const goal = driver === "demo" ? direction : text(b.direction);
          const identity = Object.fromEntries(
            ["bundleId", "version", "buildNumber", "displayName"]
              .filter((k) => text(b[k]))
              .map((k) => [k, text(b[k], 160)]),
          );
          const next = await create(
            goal,
            driver,
            identity,
            multipart ? b.files : [],
            text(b.deviceRequirement, 1200),
            {
              botTeam: b.botTeam,
              purpose: b.purpose || (driver === "demo" ? "trial" : "product"),
              autoDispatch:
                b.autoDispatch === true || b.autoDispatch === "true",
              surface: b.surface || "new-ios",
              evidence: text(b.evidence, 12000),
              marketEvidence: text(b.marketEvidence, 12000),
            },
          );
          if (next.autoDispatch) loop.wake(next.id);
          return send(201, { id: next.id, autoDispatch: !!next.autoDispatch });
        }
        if (s) {
          if (sub === "impact") return send(201, await recordImpact(s.id, b));
          if (sub === "learn") {
            if (s.driver !== "model" || !milestones.includes(s.phase))
              throw err(409, "此项目尚不能复盘");
            return send(
              202,
              launch(s.id, sub, () => learn(s.id)),
            );
          }
          if (sub === "observation") {
            if (
              running.has(s.id) ||
              !pendingObservation(s) ||
              pendingObservation(s).source !== b.source
            )
              throw err(409, "本版没有待补的观察记录");
            await requestEvidenceReview(s.id, b.source, b.report);
            if (s.autoDispatch) {
              await loop.resume(s.id);
              return send(202, { id: s.id, accepted: true });
            }
            return send(
              202,
              launch(s.id, sub, () => work(s.id, { log: () => {} })),
            );
          }
          if (sub === "product-review") {
            if (running.has(s.id)) throw err(409, "项目正在执行");
            await requestFitReview(
              s.id,
              b.feedback,
              b.evidence,
              undefined,
              b.marketEvidence,
            );
            if (s.autoDispatch) {
              if (running.has(s.id)) throw err(409, "项目正在执行");
              await loop.resume(s.id);
              return send(202, { id: s.id, accepted: true });
            }
            return send(
              202,
              launch(s.id, sub, () => work(s.id, { log: () => {} })),
            );
          }
          if (sub === "device-verification") {
            await confirmDeviceGate(s.id, b.source, b.evidence, b.results);
            return send(200, { ok: true });
          }
          if (sub === "run") {
            if (canRecheckArtwork(s)) await recheckArtwork(s.id);
            else if (terminal.has(s.phase))
              throw err(409, "该阶段不能启动，请查看项目状态");
            if (s.autoDispatch) {
              if (running.has(s.id)) throw err(409, "项目正在执行");
              await loop.resume(s.id);
              return send(202, { id: s.id, accepted: true });
            }
            return send(
              202,
              launch(s.id, sub, () => work(s.id, { log: () => {} })),
            );
          }
          if (["sign", "prepare", "upload", "submit", "sync"].includes(sub)) {
            if (s.purpose === "trial" && ["upload", "submit"].includes(sub))
              throw err(409, "交付演练不能上传或送审");
            if (s.driver === "demo")
              throw err(409, "演示项目不能发往 App Store，请新建正式项目");
            const valid = {
              sign: ["ready"],
              prepare: ["signed", "prepared"],
              upload: ["prepared"],
              submit: ["uploaded"],
              sync: [
                "uploading",
                "uploaded",
                "submitting",
                "submitted",
                "listed",
              ],
            };
            if (!valid[sub].includes(s.phase))
              throw err(409, "当前阶段不能执行此操作");
            if (
              ["upload", "submit"].includes(sub) &&
              (!s.releaseHash ||
                b.approve !== s.releaseHash ||
                b.confirm !== true)
            )
              throw err(409, "需要确认当前版本的发布清单");
            const actions = {
              sign: () => archive(s.id, text(b.team, 20)),
              prepare: async () => {
                const p = Object.fromEntries(
                  [
                    "supportURL",
                    "privacyURL",
                    "firstName",
                    "lastName",
                    "email",
                    "phone",
                    "whatsNew",
                  ].map((k) => [k, text(b[k])]),
                );
                p.releaseAfterApproval = b.releaseAfterApproval === true;
                const file = join(
                  dir,
                  "release",
                  "desk-profile-" + randomUUID() + ".json",
                );
                await save(file, p);
                await prepare(s.id, file);
              },
              upload: () => ship(s.id, sub, b.approve),
              submit: () => ship(s.id, sub, b.approve),
              sync: () => sync(s.id),
            };
            return send(202, launch(s.id, sub, actions[sub]));
          }
        }
      }
      throw err(404, "找不到该页面或记录");
    } catch (e) {
      send(e.status || (e.code === "ENOENT" ? 404 : 400), {
        error: e.code === "ENOENT" ? "找不到该记录" : e.message,
      });
    }
  });
  server.once("listening", () => {
    void office.recover().catch((e) => console.error(e.message));
    conversations.start();
    watcher.start();
    void loop.recover().catch((e) => console.error(e.message));
  });
  server.once("close", () => {
    conversations.stop();
    office.close();
    loop.stop();
    watcher.stop();
  });
  return server;
}
