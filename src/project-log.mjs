import { correspondence } from "./review-mail.mjs";
import { assignments } from "./project-tasks.mjs";
import { runDir } from "./files.mjs";
// Only addressed mail, recorded actions, and actual receipts. No inferred conversations.
export async function projectLog(s, p) {
  const rows = [];
  const add = (id, at, from, to, kind, text, ref = "") =>
    rows.push({ id, at: at || null, from, to, kind, text, ref });
  if (s) {
    const history = new Map(
      s.history.filter((h) => h.message).map((h) => [h.message, h]),
    );
    for (const m of s.mail) {
      const h = history.get(m.id),
        at = m.createdAt || (m.id === 1 ? s.created : null);
      add("m" + m.id, at, m.from, m.to, m.kind, m.text, "工单 #" + m.id);
      for (const d of m.projectDirection || [])
        add(
          "direction" + m.id + d.thread,
          m.lastStarted,
          "CEO",
          m.to,
          "received_direction",
          d.direction,
          "工单 #" + m.id,
        );
      if (m.error)
        add(
          "e" + m.id,
          m.lastStarted,
          m.to,
          null,
          "error",
          m.error,
          "工单 #" + m.id,
        );
      if (h) {
        const to =
          h.type === "reply"
            ? m.from
            : h.type === "ask_ceo"
              ? "CEO"
              : s.members.includes(h.to)
                ? h.to
                : null;
        add("h" + m.id, h.at, h.from, to, h.type, h.text, "工单 #" + m.id);
      }
    }
    for (const [i, h] of s.history.entries())
      if (!h.message) add("event" + i, h.at, h.from, h.to, h.type, h.text);
  }
  if (p) {
    const who = (k) => p.botTeam?.[k] || k;
    for (const [i, h] of p.history.entries())
      add(
        "phase" + i,
        h.at,
        "EVE",
        null,
        "phase",
        h.from + " → " + h.next + (h.note ? "：" + h.note : ""),
        "第 " + h.attempt + " 轮",
      );
    for (const t of await assignments(p.id, { journal: true })) {
      add(
        "task-" + t.owner + t.key,
        t.started,
        "EVE",
        who(t.owner),
        "assigned",
        t.kind,
        t.key,
      );
      for (const thread of t.directionThreads)
        add(
          "received" + t.owner + t.key + thread,
          t.started,
          "CEO",
          who(t.owner),
          "received_direction",
          "已纳入项目对话 " + thread + " 的方向",
          t.key,
        );
      if (t.consult?.question)
        add(
          "ask-" + t.owner + t.key,
          t.started,
          who(t.consult.from),
          who(t.owner),
          "consult",
          t.consult.question,
          t.key,
        );
      if (t.finished && t.consult?.answer)
        add(
          "advice-" + t.owner + t.key,
          t.finished,
          who(t.owner),
          who(t.consult.from),
          "reply",
          [t.consult.answer, t.consult.tradeoff].filter(Boolean).join("；"),
          t.key,
        );
      if (t.lastFailure)
        add(
          "failed-" + t.owner + t.key,
          t.lastFailedAt,
          who(t.owner),
          null,
          "error",
          t.lastFailure,
          t.key,
        );
      if (t.finished)
        add(
          "result-" + t.owner + t.key,
          t.finished || t.errorAt,
          who(t.owner),
          null,
          t.blocked ? "blocked" : "completed",
          t.blocked || t.kind,
          t.key,
        );
    }
    for (const [i, d] of (p.discussions || []).entries()) {
      const ref = "技术会商 · 第 " + d.round + " 轮",
        at = p.history.find(
          (h) => h.from === "consult" && h.attempt === d.round,
        )?.at;
      for (const [j, q] of d.questions.entries())
        add(
          "dis" + i + "q" + j,
          at,
          who(q.from),
          who("cto"),
          "consult",
          q.question,
          ref,
        );
      for (const [role, key] of [
        ["product", "pm"],
        ["design", "design"],
        ["qa", "qa"],
      ])
        if (d[key])
          add(
            "dis" + i + key,
            at,
            who(role),
            who("cto"),
            "reply",
            d[key].recommendation,
            ref,
          );
      if (d.resolution)
        add(
          "dis" + i + "result",
          at,
          who("cto"),
          null,
          "resolution",
          [d.resolution.decision, d.resolution.reason, d.resolution.blocker]
            .filter(Boolean)
            .join("；"),
          ref,
        );
    }
    for (const c of await correspondence(runDir(p.id))) {
      add(
        "pr" + c.id,
        c.sentAt,
        who(c.from),
        who(c.to),
        "pr",
        [c.assessment, ...c.findings].join("\n"),
        c.pr + " · " + c.head.slice(0, 8),
      );
      if (c.receipt)
        add(
          "read" + c.id,
          c.receipt.readAt,
          who(c.to),
          who(c.from),
          "read",
          c.receipt.action,
          c.pr + " · " + c.head.slice(0, 8),
        );
    }
  }
  return rows.sort((a, b) => (a.at || "").localeCompare(b.at || ""));
}
