const roomWords = {
  queued: "已送入收件箱",
  discussing: "团队讨论中",
  decision: "等你决定",
  adopted: "已纳入项目方向",
  deferred: "已记录建议",
  declined: "保留原方向",
  answered: "已回复",
  failed: "回复中断",
  resolution: "技术决定",
  blocked: "遇到阻碍",
  question: "提问",
  idea: "新想法",
  answer: "答复",
  triage: "分析想法",
  consult: "请教同事",
  opinion: "同事意见",
  synthesis: "讨论结论",
  approve: "同意调整",
  decline: "不采用",
  assigned: "派发工单",
  completed: "完成工单",
  error: "遇到问题",
  phase: "阶段变化",
  pr: "PR 评论",
  read: "作者回执",
  implement: "开发",
  review: "请求评审",
  rework: "返工",
  consultation: "咨询",
  reply: "回信",
  message: "消息",
  received_direction: "工单接收方向",
};
const roomName = (r, k) =>
  k === "CEO"
    ? "你（CEO）"
    : r.people.find((p) => p.key === k || p.id === k)?.name || k || "";
const roomKind = (k) => roomWords[k] || actionText[k] || jobs[k] || k;
const roomLink = (id, log = false) =>
  '<a class="btn" href="#room/' +
  esc(id) +
  (log ? "/log" : "") +
  '">' +
  (log ? "工作日志" : "项目对话") +
  "</a>";
const roomButton = (kind, label, id = "", primary = false) =>
  '<button type="button" class="btn ' +
  (primary ? "primary" : "") +
  '" data-act="room-' +
  kind +
  '" data-thread="' +
  esc(id) +
  '">' +
  esc(label) +
  "</button>";
const logFilters = new Map();
function roomPage() {
  const r = P,
    a = route(),
    id = a.id,
    log = a.section === "log",
    back = id.startsWith("g-") ? "mission" : "project";
  const top =
    '<a class="back" href="#' +
    back +
    "/" +
    esc(id) +
    '">‹ 返回项目</a>' +
    head(
      log ? "项目工作日志" : "项目对话",
      r.title || "当前项目",
      log ? roomLink(id) : roomLink(id, true),
    );
  if (log) {
    const names = [
        ...new Set(r.worklog.flatMap((m) => [m.from, m.to]).filter(Boolean)),
      ],
      group = (k) => r.people.find((p) => p.key === k || p.id === k)?.key || k,
      actor = logFilters.get(id) || "";
    const opts = [...new Set(names.map(group))]
      .map(
        (k) =>
          '<option value="' +
          esc(k) +
          '" ' +
          (k === actor ? "selected" : "") +
          ">" +
          esc(roomName(r, k)) +
          "</option>",
      )
      .join("");
    const rows = r.worklog
      .filter((m) => !actor || group(m.from) === actor || group(m.to) === actor)
      .slice()
      .reverse();
    return (
      top +
      panel(
        "已记录的工作",
        '<div class="pad"><label>筛选员工<select id="room-log-filter"><option value="">全部员工</option>' +
          opts +
          "</select></label></div>" +
          (rows
            .map(
              (m) =>
                '<article class="listrow"><div class="grow"><strong>' +
                esc(
                  roomName(r, m.from) + (m.to ? " → " + roomName(r, m.to) : ""),
                ) +
                "</strong> · " +
                esc(roomKind(m.kind)) +
                '<p class="room-text">' +
                esc(
                  ["assigned", "completed"].includes(m.kind)
                    ? jobs[m.text] || m.text
                    : m.text,
                ) +
                "</p><small>" +
                esc(m.ref || "") +
                " · " +
                esc(m.at ? fmt(m.at) : "旧记录无时间戳") +
                "</small>" +
                (m.thread
                  ? '<p><a class="linkbtn" href="#room/' +
                    esc(id) +
                    "/thread-" +
                    esc(m.thread) +
                    '">查看完整对话</a></p>'
                  : "") +
                "</div></article>",
            )
            .join("") || '<p class="empty">尚无符合条件的工单或项目消息。</p>'),
      )
    );
  }
  const focus = a.section.startsWith("thread-") ? a.section.slice(7) : null;
  const rows = r.threads
    .filter((t) => !focus || t.id === focus)
    .slice()
    .reverse()
    .map((t) => {
      const parent = t.parent && r.threads.find((p) => p.id === t.parent);
      const pending = t.pending
        .map(
          (j) =>
            '<p class="hint">' +
            esc(roomName(r, j.actor)) +
            " · " +
            esc(j.error || "等待回复") +
            "</p>",
        )
        .join("");
      const posts = t.posts
        .map(
          (m) =>
            '<div class="listrow"><div class="grow"><strong>' +
            esc(roomName(r, m.from)) +
            "</strong> → " +
            esc(roomName(r, m.to)) +
            " <small>" +
            esc(roomKind(m.type)) +
            " · " +
            esc(fmt(m.at)) +
            '</small><p class="room-text">' +
            esc(m.text) +
            "</p>" +
            (m.references?.length
              ? "<details><summary>依据的项目记录（回复时）</summary>" +
                m.references
                  .map(
                    (f) =>
                      "<p>" +
                      esc(
                        f.id +
                          " · " +
                          (f.text || "") +
                          (f.delivery ? " · " + f.delivery : "") +
                          (f.reason ? " · " + f.reason : "") +
                          (f.queued?.length
                            ? " · 待办：" +
                              f.queued
                                .map(
                                  (q) =>
                                    roomName(r, q.to) +
                                    " / " +
                                    roomKind(q.kind),
                                )
                                .join("，")
                            : ""),
                      ) +
                      "</p>",
                  )
                  .join("") +
                "</details>"
              : "") +
            "</div></div>",
        )
        .join("");
      return panel(
        (t.kind === "idea" ? "想法讨论" : "项目提问") +
          " · " +
          roomWords[t.status],
        (parent
          ? '<div class="pad hint">接着讨论：' +
            esc(parent.posts[0].text) +
            "</div>"
          : "") +
          posts +
          '<div class="pad stack">' +
          pending +
          (t.proposal
            ? "<p><strong>建议：</strong>" + esc(t.proposal) + "</p>"
            : "") +
          (t.status === "adopted"
            ? "<small>后续新工单会收到这条方向。完成与否以工单和验收结果为准。</small>"
            : "") +
          '<div class="actions">' +
          (t.status === "decision"
            ? roomButton("approve", "同意调整", t.id, true) +
              roomButton("decline", "保持原方向", t.id)
            : "") +
          (t.status === "failed"
            ? roomButton("retry", "重试未完成回复", t.id)
            : "") +
          roomButton("follow", "接着问", t.id) +
          "</div></div>",
      );
    })
    .join("");
  return (
    top +
    panel(
      "联系项目成员",
      '<div class="pad stack"><p>问负责人进度，也可以给指定员工留言。发一个想法，让团队讨论它会改变什么。</p><div class="actions">' +
        roomButton("question", "问进展", "", true) +
        roomButton("idea", "提想法") +
        roomButton("direct", "找员工") +
        "</div></div>",
    ) +
    (focus ? roomLink(id) : "") +
    (rows || '<p class="empty">还没有项目对话。</p>')
  );
}
async function roomClick(action, thread) {
  const address = route().id;
  if (["approve", "decline", "retry"].includes(action)) {
    await api("rooms/" + address + "/decision", { thread, decision: action });
    await refresh();
    return;
  }
  const old = P.threads.find((t) => t.id === thread),
    target = old?.owner || (action === "idea" && P.product) || P.lead,
    idea = action === "idea";
  dialog(
    idea
      ? "把想法告诉团队"
      : action === "question"
        ? "问项目进展"
        : action === "follow"
          ? "接着问"
          : "联系员工",
    '<form data-form="room-message" data-address="' +
      esc(address) +
      '" data-request="' +
      crypto.randomUUID() +
      '" data-parent="' +
      esc(thread || "") +
      '"><label>发给<select name="to">' +
      P.people
        .filter((p) => p.enabled)
        .map(
          (p) =>
            '<option value="' +
            esc(p.key) +
            '" ' +
            (p.key === target ? "selected" : "") +
            ">" +
            esc(p.name) +
            " · " +
            esc(p.id) +
            "</option>",
        )
        .join("") +
      '</select></label><label>消息类型<select name="kind"><option value="question">提问</option><option value="idea" ' +
      (idea ? "selected" : "") +
      '>新想法，请团队评估</option></select></label><label>你的消息<textarea name="text" maxlength="4000" required placeholder="你希望了解什么，或想让团队讨论什么？">' +
      (action === "question"
        ? "现在做到哪一步了？有什么阻碍，接下来谁负责？"
        : "") +
      '</textarea></label><button class="btn primary">发到项目</button></form>',
  );
}
document.addEventListener("change", (e) => {
  if (e.target.id === "room-log-filter") {
    logFilters.set(route().id, e.target.value);
    render();
  }
});
