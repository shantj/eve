import { join } from "node:path";
import { readdir } from "node:fs/promises";
import { runDir } from "./files.mjs";
import { optional } from "./employee-memory.mjs";
import { roster } from "./roles.mjs";
export async function assignments(id, { journal = false } = {}) {
  const out = [];
  await Promise.all(
    Object.keys(roster).map(async (owner) => {
      const dir = join(runDir(id), "employees", owner);
      await Promise.all(
        (
          await readdir(dir, { withFileTypes: true }).catch((e) => {
            if (e.code === "ENOENT") return [];
            throw e;
          })
        )
          .filter((d) => d.isDirectory())
          .map(async (d) => {
            const base = join(dir, d.name);
            const [a, r, e] = await Promise.all(
              ["assignment", "delivery", "last-error"].map((n) =>
                optional(join(base, n + ".json")),
              ),
            );
            if (a)
              out.push({
                owner,
                botId: a.botPolicy?.id,
                key: d.name,
                kind: a.job,
                started: a.startedAt,
                finished: r?.finishedAt,
                state: r
                  ? "done"
                  : e && e.at >= a.startedAt
                    ? "error"
                    : "assigned",
                ...(journal
                  ? {
                      lastFailure: e?.error,
                      lastFailedAt: e?.at,
                      ...(a.job === "adviseUI" || a.job === "adviseCore"
                        ? {
                            consult: {
                              from: a.job === "adviseUI" ? "ios" : "platform",
                              question: a.inputs?.question,
                              answer: r?.output?.advice,
                              tradeoff: r?.output?.tradeoff,
                            },
                          }
                        : {}),
                      ...(["ui", "core"].includes(a.job) &&
                      r?.output?.status === "blocked"
                        ? { blocked: r.output.question }
                        : {}),
                    }
                  : {}),
                directionThreads: (a.inputs?.projectDirection || []).map(
                  (x) => x.thread,
                ),
                model: r?.model,
                effort: r?.effort,
                error: r || !e || e.at < a.startedAt ? null : e.error,
                errorAt: e?.at,
              });
          }),
      );
    }),
  );
  return out.sort(
    (a, b) => b.started.localeCompare(a.started) || a.key.localeCompare(b.key),
  );
}
