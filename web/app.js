const $ = (s) => document.querySelector(s),
  view = $("#view"),
  modal = $("#modal");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  home: "M3 11 12 3l9 8v9h-6v-6H9v6H3z",
  folder: "M3 6h7l2 2h9v12H3z",
  team: "M15 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M17 5a3 3 0 0 1 0 6 M17 14a4 4 0 0 1 4 4v2",
  book: "M5 4h13v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2 M8 8h7 M8 12h5",
  settings:
    "M4 7h8m4 0h4M4 17h3m5 0h8M16 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M12 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  plus: "M12 5v14 M5 12h14",
  arrow: "M4 12h15m-5-5 5 5-5 5",
  stack: "m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  flag: "M5 21V4h12l-2 4 2 4H5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2",
  check: "m4 12 5 5 11-11",
  run: "m7 4 13 8-13 8z",
  box: "M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 5 8-5 M12 12v9",
};
const icon = (k) =>
  `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k] || paths.folder}"/></svg>`;
for (const el of document.querySelectorAll("[data-ico]"))
  el.insertAdjacentHTML("afterbegin", icon(el.dataset.ico));
const labels = {
  bots: "Bot 团队",
  room: "项目交流",
  mission: "目标详情",
  home: "工作总览",
  projects: "项目档案",
  team: "公司成员",
  decisions: "决策记录",
  settings: "服务设置",
  apple: "提审账号",
};
const stages = {
  charter: "项目立项",
  discovery: "产品研究",
  product_review: "用户目标复核",
  product_hold: "产品待返工",
  design: "设计与架构",
  contract: "验收约定",
  contract_fix: "QA 按 PM 反馈改测试",
  build: "工程开发",
  consult: "工程阻塞会商",
  walkthrough: "设计与产品走查",
  collect_evidence: "QA 同版补测",
  pulls: "创建 PR",
  test: "模拟器测试",
  review: "工程评审与成品走查",
  approve: "CTO 签核",
  ready: "工程已签核",
  blocked: "等待 CEO",
  signed: "已签名",
  prepared: "待批准上传",
  uploaded: "已上传",
  submitted: "已送审",
  listed: "已上架",
  uploading: "上传待核对",
  submitting: "送审待核对",
};
const jobs = {
  planWalk: "PM 编排用户场景",
  consultPM: "PM 核对工程阻塞的产品影响",
  consultDesign: "设计师回应交互取舍",
  consultQA: "QA 给出会商后的验证方法",
  designWalk: "设计师走查候选界面",
  productWalk: "PM 走查候选功能",
  fitPlan: "PM 定义用户结果与反例",
  fitDemand: "用户研究：检验需求假设",
  fitCoverage: "PM 核对验收能否区分成功与失败",
  fitTech: "CTO 审查目标可行性",
  fitQA: "QA 核对用户目标",
  charter: "制定项目章程",
  product: "定义产品需求",
  research: "研究用户假设",
  design: "设计交互",
  architecture: "确定技术接口",
  acceptance: "编写验收契约",
  ui: "开发客户端",
  core: "实现平台逻辑",
  listing: "准备商店资料",
  adviseUI: "答复客户端问题",
  adviseCore: "答复平台问题",
  decision: "裁决技术分歧",
  reviewUI: "评审客户端 PR",
  reviewCore: "评审平台 PR",
  verify: "独立验收",
  approve: "批准集成",
  readUI: "客户端作者读取 PR 评论",
  readCore: "平台作者读取 PR 评论",
};
const abbr = {
  ops: "运",
  product: "产",
  growth: "研",
  design: "设",
  cto: "技",
  ios: "端",
  platform: "台",
  qa: "测",
  release: "发",
};
const end = new Set([
  "product_hold",
  "ready",
  "blocked",
  "signed",
  "prepared",
  "uploaded",
  "submitted",
  "listed",
  "uploading",
  "submitting",
]);
const stage = (s) => stages[s] || s,
  role = (k) => D?.roster[k]?.name || k,
  fmt = (v) =>
    v
      ? new Date(v).toLocaleString("zh-CN", {
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : "—";
let D,
  P,
  tab = "overview",
  ticket = 0,
  noticeTimer,
  returnFocus = null;
const route = () => {
  const [key = "home", id = "", section = "overview"] = (
    location.hash.slice(1) || "bots"
  ).split("/");
  return { key, id, section };
};
const api = async (path, data) => {
  const r = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers:
            data instanceof FormData
              ? { "X-Eve-Desk": "1" }
              : { "Content-Type": "application/json", "X-Eve-Desk": "1" },
          body: data instanceof FormData ? data : JSON.stringify(data),
        },
  );
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "请求失败");
  return result;
};
const badge = (s, c = "") => `<span class="badge ${c}">${esc(s)}</span>`;
const stateBadge = (p) =>
  badge(
    p.busy
      ? "执行中"
      : p.outcome?.invalid
        ? "验收证据已失效"
        : p.automation?.status === "waiting"
          ? "等待自动重试"
          : p.error
            ? "需处理"
            : stage(p.phase),
    p.outcome?.invalid ||
      p.error ||
      ["blocked", "product_hold"].includes(p.phase)
      ? "warn"
      : ["ready", "listed"].includes(p.phase)
        ? "good"
        : "",
  );
const btn = (a, t, primary = false, i = "") =>
  `<button type="button" class="btn ${primary ? "primary" : ""}" data-act="${a}">${i ? icon(i) : ""}${esc(t)}</button>`;
const link = (url, title) =>
  `<a class="btn" target="_blank" rel="noopener" href="${url}">${esc(title)}</a>`;
const person = (k, i) =>
  `<span class="initial c${i % 3}">${abbr[k] || "职"}</span>`;
const head = (title, desc, action = "") =>
  `<div class="pagehead"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;
const panel = (title, body, more = "") =>
  `<section class="panel"><div class="panelhead"><h2>${esc(title)}</h2>${more}</div>${body}</section>`;
const note = (t) => `<div class="note">${esc(t)}</div>`;
function tell(t) {
  clearTimeout(noticeTimer);
  const n = $("#notice");
  n.textContent = t;
  n.hidden = false;
  noticeTimer = setTimeout(() => (n.hidden = true), 4200);
}
function dialog(title, content) {
  returnFocus = document.activeElement;
  $("#dialog-body").innerHTML =
    `<div class="rowhead"><h2>${esc(title)}</h2><button class="x" data-act="close" aria-label="关闭">×</button></div><div class="section">${content}</div><div class="err secondaryline" role="alert" id="form-error"></div>`;
  if (!modal.open) modal.showModal();
  const f = modal.querySelector("textarea,input:not([type=checkbox])");
  if (f) f.focus();
}
modal.addEventListener("close", () => {
  if (returnFocus?.isConnected) returnFocus.focus();
});
function failure(e) {
  const t = e.message || String(e);
  if (modal.open) $("#form-error").textContent = t;
  else tell(t);
}
function projectRow(p) {
  return `<a class="listrow" href="#project/${p.id}"><span class="icoBox">${icon("folder")}</span><div class="grow"><strong>${esc(p.title)}</strong><small>${p.driver === "demo" ? "固定演示" : p.purpose === "trial" ? "交付演练" : "正式项目"} · 第 ${p.attempt} 轮</small></div>${stateBadge(p)}</a>`;
}
function home() {
  const p = D.projects[0],
    active = D.projects.filter((x) => x.busy).length,
    team = Object.keys(D.roster).length;
  const stats = [
    ["team", team, "iOS 工作流岗位", ""],
    ["run", active, "正在执行的项目", "mint"],
    [
      "box",
      D.projects.filter((x) =>
        [
          "ready",
          "signed",
          "prepared",
          "uploaded",
          "submitted",
          "listed",
        ].includes(x.phase),
      ).length,
      "工程已签核项目",
      "peach",
    ],
  ];
  return (
    head(
      "CEO 工作台",
      "从一个产品方向开始，查看团队如何把它变成交付。",
      btn("new", "新建项目", true, "plus"),
    ) +
    `<section class="hero"><div class="copy"><span class="k">${icon("stack")}${p ? "最近的项目" : "公司已就绪"}</span><h2>${p ? esc(p.title) : "把第一个方向交给团队"}</h2><p>${p ? esc((p.driver === "demo" ? "演示项目" : p.purpose === "trial" ? "交付演练" : "正式项目") + " · " + stage(p.phase) + " · 第 " + p.attempt + " 轮") : "填写要解决的问题，COO 会先梳理范围。"}</p>${p ? `<a class="linkbtn" href="#project/${p.id}">进入项目 ${icon("arrow")}</a>` : btn("demo", "体验示例项目")}</div><img class="art" src="/office.svg" alt=""></section><div class="stats">${stats.map(([i, n, t, c]) => `<div class="stat"><div class="icoBox ${c}">${icon(i)}</div><div><strong>${n}</strong><p>${t}</p></div></div>`).join("")}</div><div class="columns">${panel("项目档案", D.projects.slice(0, 4).map(projectRow).join("") || '<p class="empty">尚未立项，可以先体验演示。</p>', '<a class="linkbtn" href="#projects">查看全部</a>')}${panel("团队值班", `<div class="pad stack"><h3>${active ? "团队正在执行项目" : "团队待命中"}</h3><p class="sub">员工按任务工作。服务运行时，关闭浏览器也能继续执行。</p><a class="linkbtn" href="#team">查看 9 个岗位 ${icon("arrow")}</a></div>`)}</div>`
  );
}
function projects() {
  return (
    head(
      "项目档案",
      "打开一个项目，可以查看员工工单、签核记录和测试截图。",
      btn("new", "新建项目", true, "plus"),
    ) +
    panel(
      "全部项目",
      D.projects.map(projectRow).join("") ||
        '<p class="empty">还没有项目。</p>',
      btn("demo", "创建演示项目"),
    )
  );
}
function team() {
  return (
    head(
      "公司成员",
      "每个员工有自己的经验与技能。打开档案可查学习作业、经验来源和采用记录。",
      btn("academy", "公司能力库"),
    ) +
    `<div class="slist">${Object.entries(D.roster)
      .map(
        ([k, r], i) =>
          `<article class="person">${person(k, i)}<div><h3>${esc(r.name)}</h3><div class="meta">${D.working.some((w) => w.owner === k) ? badge("正在处理工单", "good") : badge("待命")}</div><p class="sub">${esc(r.owns)}</p><button class="linkbtn" data-act="employee" data-owner="${k}">经验与技能</button></div></article>`,
      )
      .join("")}</div>`
  );
}
function capabilityLibrary(c) {
  const labels = {
    connected: "已枚举工具",
    host: "依赖 Codex 宿主",
    auth: "需 EVE 账号授权",
    unreachable: "本机连接未成功",
    unverified: "未探测",
    disabled: "原配置禁用",
    unsupported: "暂不支持此传输",
  };
  const skills = c.skills
    .map(
      (s) =>
        '<div class="listrow"><div><strong>' +
        esc(s.name) +
        "</strong><p>" +
        esc(s.source) +
        " · " +
        (s.enabled ? "已导入" : "未启用") +
        (s.files ? " · " + esc(s.files) + " 个文件" : "") +
        "</p></div></div>",
    )
    .join("");
  const tools = c.mcp
    .map(
      (m) =>
        '<details class="reviewpost"><summary>' +
        esc(m.name) +
        " · " +
        esc(labels[m.state] || m.state) +
        "</summary><p>来源：" +
        esc(m.origins.map((o) => o.source).join("、")) +
        "</p>" +
        (m.verified
          ? "<p>上次调用成功：" +
            esc(role(m.verified.owner)) +
            " · " +
            esc(m.verified.tool) +
            " · " +
            fmt(m.verified.at) +
            "</p>"
          : "") +
        "<p>员工可请求：" +
        esc(
          m.state === "connected" && m.callable.length
            ? m.callable.join("、")
            : "尚无可独立调用的动作",
        ) +
        "</p><p>已发现工具：" +
        esc(
          [...new Set([...m.discovered, ...m.toolNames])].join("、") ||
            "未取得清单",
        ) +
        "</p></details>",
    )
    .join("");
  return (
    "<p>技能 " +
    c.skills.filter((s) => s.enabled).length +
    " 项已导入 / 共 " +
    c.skills.length +
    " 项。MCP 共 " +
    c.mcp.length +
    " 个。已读课程不代表已获得外部账号或设备权限。</p>" +
    btn("sync-library", "重新同步本机目录") +
    " " +
    btn("study-team", "安排岗位学习") +
    "<h3>MCP 服务</h3>" +
    tools +
    "<h3>技能目录</h3>" +
    skills
  );
}
function employeeFile(p, library) {
  const method = (k) =>
    "<ol>" +
    k.steps.map((x) => "<li>" + esc(x) + "</li>").join("") +
    "</ol><p>如何验证：" +
    esc(k.check) +
    "</p>";
  const work = (id) =>
    '<a href="#project/' +
    encodeURIComponent(id) +
    '/work">' +
    esc(D.projects.find((p) => p.id === id)?.title || id) +
    "</a>";
  const cards = p.records
    .map(
      (r) =>
        '<article class="reviewpost"><strong>' +
        esc(r.skill.title) +
        "</strong> " +
        badge("v" + r.version + " · " + (r.active ? "使用中" : "已修订")) +
        "<p>" +
        esc(r.lesson) +
        "</p><p>适用：" +
        esc(r.skill.when) +
        "</p>" +
        method(r.skill) +
        (r.revisionReason
          ? "<p>修订原因：" + esc(r.revisionReason) + "</p>"
          : "") +
        (r.failure
          ? "<p>同一问题再次发生 · " +
            esc(r.failure.source) +
            "：</p><blockquote>" +
            esc(r.failure.quote) +
            "</blockquote>"
          : "") +
        "<details><summary>经验来源</summary><p>" +
        work(r.project) +
        " · " +
        esc(r.sourceKey) +
        "</p><blockquote>" +
        esc(r.quote) +
        "</blockquote></details></article>",
    )
    .join("");
  const receipts = p.uses
    .flatMap((u) =>
      u.items.map(
        (x) =>
          "<p>" +
          work(u.project) +
          " · " +
          esc(u.key) +
          " · " +
          esc(p.records.find((r) => r.id === x.id)?.skill.title || x.id) +
          " · " +
          (x.status === "applied" ? "已采用" : "不适用") +
          "：" +
          esc(x.reason) +
          (x.quote ? "<br>交付原文：" + esc(x.quote) : "") +
          "</p>",
      ),
    )
    .join("");
  return (
    '<p class="hint">员工编号 ' +
    esc(p.employeeId) +
    "</p><h3>岗位基础技能 · v" +
    esc(p.starter.version) +
    "</h3><strong>" +
    esc(p.starter.title) +
    "</strong>" +
    method(p.starter) +
    "<h3>岗位课程 · 读本与情境练习</h3>" +
    ((p.courses || [])
      .map(
        (x) =>
          '<details class="reviewpost"><summary>' +
          esc(x.id) +
          "</summary><p>适用：" +
          esc(x.when) +
          "</p><p>练习：" +
          esc(x.example) +
          "</p><p>怎么验收：" +
          esc(x.check) +
          "</p><p>能力边界：" +
          esc(x.limit) +
          "</p></details>",
      )
      .join("") || "<p>尚未完成课程。</p>") +
    (library?.skills?.some((s) => s.enabled)
      ? '<form data-form="elective" data-owner="' +
        esc(p.owner) +
        '"><label>按需选修其他课程<select name="course">' +
        library.skills
          .filter((s) => s.enabled)
          .map(
            (s) =>
              '<option value="' +
              esc(s.id) +
              '">' +
              esc(s.name) +
              " · " +
              esc(s.source) +
              "</option>",
          )
          .join("") +
        '</select></label><button class="btn">学习所选课程</button></form>'
      : "") +
    "<h3>从实际项目积累的经验与技能</h3>" +
    (cards || "<p>尚无有据可查的个人复盘。</p>") +
    "<h3>后来哪些工单采用了这些经验</h3>" +
    (receipts || "<p>尚无跨项目采用或跳过记录。</p>")
  );
}
function decisions() {
  return (
    head(
      "决策记录",
      "写下公司长期遵守的原则。新项目立项时会保存当时的决策快照。",
      btn("memo", "记录决定", true, "plus"),
    ) +
    panel(
      "CEO 决定",
      D.decisions.length
        ? D.decisions
            .map(
              (d) =>
                `<article class="person"><span class="initial c2">董</span><div class="grow"><div>${esc(d.text)}</div><small>CEO · ${fmt(d.date)}</small></div></article>`,
            )
            .join("")
        : '<p class="empty">还没有公司决定。可记录目标用户、预算边界或产品原则。</p>',
    )
  );
}
const field = (key, label, value = "", type = "text", required = true) =>
  `<label>${label}<input name="${key}" type="${type}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
function effortSelect(name, current, inherit = false) {
  const options = [
    ...(inherit ? [["", "继承公司默认"]] : []),
    ["low", "low（低）"],
    ["medium", "medium（中）"],
    ["high", "high（高）"],
    ["provider", "由服务决定（不发送参数）"],
  ];
  return `<label>推理强度<select name="${name}">${options.map(([v, label]) => `<option value="${v}" ${current === v ? "selected" : ""}>${label}</option>`).join("")}</select></label>`;
}
function employeeSettings(c) {
  const rows = Object.entries(D.roster).map(([id, r]) => {
    const custom = c.roles?.[id] || {};
    return `<fieldset class="employee-policy"><legend>${esc(r.name)}</legend><div class="pair"><label>模型<input name="model_${id}" list="model-ids" value="${esc(custom.model || "")}" placeholder="继承公司默认"></label>${effortSelect("effort_" + id, custom.effort || "", true)}</div></fieldset>`;
  });
  return `<details><summary>按岗位设置模型与推理强度</summary><p class="hint secondaryline">两项可以分别继承。例如，仅给 QA 填写不同模型，它仍会使用公司的默认推理强度。请使用当前服务支持的模型 ID。</p>${rows.join("")}</details>`;
}
function settingsPage() {
  const c = D.settings;
  return (
    head(
      "服务设置",
      "当前连接：" +
        c.provider +
        "。本机 Maestro 需要 VS Code 的 Agent Maestro API Server 在线。演示不调用模型。",
    ) +
    `<div class="formbox">${panel("模型连接", `<form class="pad" data-form="settings">${field("url", "服务地址", c.url, "url")}<div class="pair"><label>公司默认模型<input name="model" required list="model-ids" value="${esc(c.model)}"></label>${effortSelect("effort", c.effort)}</div><datalist id="model-ids"><option value="gpt-6.2-astra"></option><option value="gpt-6.2-sol"></option></datalist><label>API Key<input name="key" type="password" autocomplete="new-password" placeholder="${c.hasKey ? "已配置；留空保留当前密钥" : "本机无认证的服务可留空"}"></label><p class="hint">保存在本机，不会回显。更换服务地址时请重新填写密钥。</p><label>响应格式<select name="mode"><option value="schema">严格 JSON Schema</option><option value="object" ${c.mode === "object" ? "selected" : ""}>JSON Object（兼容模式）</option></select></label>${employeeSettings(c)}<div class="actions"><button class="btn primary">保存连接</button>${badge(c.hasKey ? "已保存密钥" : "未填写 API Key", c.hasKey ? "good" : "")}</div></form>`)}${panel("服务如何运行", '<div class="pad stack"><p>这是仅监听本机的服务。浏览器只是入口；关闭页面不会停工。Mac 关机、休眠或服务停止时，员工不能执行任务。</p><p class="hint">重启服务后，已交给团队的目标会从保存的阶段恢复。草案和等待 CEO 的项目不会自动开工。公司档案保存在本机磁盘。</p><button class="btn" data-act="stop">停止本机服务</button></div>')}</div>`
  );
}
function mailboxState() {
  const m = D.reviewMailbox,
    c = D.releaseAccount;
  return (
    '<div class="rowhead">' +
    badge(c.enabled ? "每分钟检查" : "监听未开启", c.enabled ? "good" : "") +
    "<small>最近检查：" +
    fmt(m.checkedAt) +
    "</small></div><p>最近收到 Apple 邮件：" +
    fmt(m.lastSignal) +
    "　最近核对待审项目：" +
    fmt(m.lastSweep) +
    "</p>" +
    (m.error ? note(m.error) : "")
  );
}
function accountPage() {
  const c = D.releaseAccount;
  return (
    head(
      "提审账号",
      "发行经理通过 App Store Connect API 提审，使用收件箱发现审核更新。",
    ) +
    '<div class="formbox"><form class="panel pad" data-form="account"><h2>App Store Connect</h2><p class="hint">填写你在 Apple 使用的账号邮箱。实际授权使用团队 API 密钥，无需在这里填写 Apple ID 密码。</p>' +
    field("email", "提审账号邮箱", c.email, "email", false) +
    '<div class="pair">' +
    field("team", "Apple Team ID", c.team, "text", false) +
    field("keyId", "API Key ID", c.keyId, "text", false) +
    "</div>" +
    field("issuer", "Issuer ID", c.issuer, "text", false) +
    field("keyFile", "本机私钥路径（.p8）", c.keyFile, "text", false) +
    '<h2>审核通知收件箱</h2><p class="hint">使用实际接收 Apple 通知的邮箱。仅支持 TLS IMAP 和密码或邮箱专用密码；只读打开 INBOX，不改动邮件。更换主机、端口或用户后需重填密码。</p><div class="pair">' +
    field("host", "IMAP 主机", c.host, "text", false) +
    field("port", "TLS 端口", c.port, "number") +
    "</div>" +
    field("user", "邮箱登录名", c.user, "text", false) +
    '<label>邮箱专用密码<input type="password" name="password" autocomplete="new-password" placeholder="' +
    (c.hasPassword ? "已保存；留空保留" : "仅保存在本机") +
    '"></label>' +
    (c.hasPassword
      ? '<label class="check"><input type="checkbox" name="clearPassword">清除已保存的邮箱密码</label>'
      : "") +
    '<label class="check"><input name="enabled" type="checkbox" ' +
    (c.enabled ? "checked" : "") +
    '>在工作台服务运行时监听审核邮件</label><div class="actions"><button class="btn primary">保存提审账号</button></div></form>' +
    panel(
      "监听状态",
      '<div class="pad stack"><div id="mail-status">' +
        mailboxState() +
        '</div><p class="hint">Apple 来信触发版本核对；项目只在 Apple 确认对应构建的状态后更新。邮件不会触发上传或重新送审。</p><div class="actions">' +
        btn("mailtest", "测试已保存的邮箱连接") +
        btn("mailcheck", "立即检查") +
        "</div></div>",
    ) +
    "</div>"
  );
}
function newDialog() {
  dialog(
    "新建项目",
    `<form data-form="new"><input type="hidden" name="autoDispatch" value="true"><label>交付位置<select name="surface"><option value="new-ios">新建独立 iOS App</option><option value="existing-ios">现有 iOS App 内（当前须接入宿主执行器）</option></select></label><label>项目用途<select name="purpose"><option value="product">产品探索：先验证用户是否需要</option><option value="trial">交付演练：测试 EVE，不提交商店</option></select></label><label>CEO 方向<textarea name="direction" required maxlength="4000" placeholder="为谁做什么？已有 PRD 时，可以只添加附件。"></textarea></label><label>用户观察（选填）<textarea name="marketEvidence" maxlength="12000" placeholder="目标用户现在怎么做，哪里困难？只填实际观察。"></textarea></label><label>技术实测记录（选填）<textarea name="evidence" maxlength="12000" placeholder="已经观察到什么？设想、计划不用填。"></textarea></label><label>项目附件（选填）<input type="file" multiple accept=".pdf,.docx,.md,.txt" aria-describedby="attachment-help"></label><p class="hint" id="attachment-help">可分次添加 PDF、Word（.docx）、Markdown 或 TXT。最多 5 份，每份 5 MB，合计 10 MB。团队读取正文，扫描件请先做文字识别。</p><ul class="attachment-list" aria-label="已选附件" aria-live="polite"></ul>${bindingFields()}<details><summary>iOS 发布标识（选填）</summary><div class="stack secondaryline">${field("displayName", "App 显示名称", "", "text", false)}${field("deviceRequirement", "上传前必须在真机核实什么？（选填）", "", "text", false)}${field("bundleId", "Bundle ID", "", "text", false)}<div class="pair">${field("version", "版本", "1.0")}${field("buildNumber", "构建号", "1")}</div></div></details><p class="hint">项目保存在本机，不需要 GitHub 地址，也不会自动推送。正式上架请填写已注册的 Bundle ID。</p><div class="actions"><button class="btn primary">交给团队执行</button><button type="button" class="btn" data-act="close">取消</button></div></form>`,
  );
  const form = modal.querySelector("form"),
    picker = form.querySelector('input[type="file"]'),
    list = form.querySelector(".attachment-list");
  let files = [];
  function update() {
    form.elements.direction.required = !files.length;
    list.innerHTML = files
      .map(
        (f, i) =>
          "<li><span>" +
          esc(f.name) +
          " <small>" +
          esc(fileSize(f.size)) +
          '</small></span><button class="btn" type="button" data-remove="' +
          i +
          '" aria-label="移除 ' +
          esc(f.name) +
          '">移除</button></li>',
      )
      .join("");
  }
  picker.addEventListener("change", () => {
    const selected = [...files, ...picker.files];
    picker.value = "";
    const error =
      selected.length > 5
        ? "最多可添加 5 份附件"
        : selected.some((f) => !/[.](pdf|docx|md|txt)$/i.test(f.name))
          ? "请选择 PDF、DOCX、MD 或 TXT 文件"
          : selected.some((f) => !f.size || f.size > 5 * 1024 * 1024)
            ? "文件不能为空，每份最多 5 MB"
            : selected.reduce((sum, f) => sum + f.size, 0) > 10 * 1024 * 1024
              ? "附件总大小不能超过 10 MB"
              : "";
    $("#form-error").textContent = error;
    if (!error) {
      files = selected;
      update();
    }
  });
  list.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-remove]");
    if (b) {
      files.splice(Number(b.dataset.remove), 1);
      $("#form-error").textContent = "";
      update();
    }
  });
  form.addEventListener("formdata", (e) => {
    for (const f of files) e.formData.append("attachments", f, f.name);
  });
}
const fileSize = (n) =>
  n < 1024 * 1024
    ? Math.max(1, Math.ceil(n / 1024)) + " KB"
    : (n / (1024 * 1024)).toFixed(1) + " MB";
function journeyPanel(w, base) {
  const groups = w.cases
    .filter((c) => c.frames?.length)
    .map((c) => ({ name: c.id, frames: c.frames }));
  for (const p of w.journey?.profiles || [])
    for (const j of p.journeys)
      groups.push({
        name:
          j.id +
          " · iOS " +
          p.device.osVersion +
          " · " +
          (p.size === "large" ? "标准字号" : "最大辅助字号"),
        frames: j.frames,
      });
  let i = 0;
  return groups
    .map(
      (g) =>
        "<details><summary>" +
        esc(g.name) +
        ' · 连续画面</summary><div class="shots">' +
        g.frames
          .map((f) => {
            const url =
              base +
              "/walk-frames/" +
              w.round +
              "/" +
              (w.revision || 0) +
              "/" +
              i++;
            return (
              '<a target="_blank" rel="noopener" href="' +
              url +
              '"><img loading="lazy" src="' +
              url +
              '" alt="步骤 ' +
              f.step +
              '">步骤 ' +
              f.step +
              "</a>"
            );
          })
          .join("") +
        "</div></details>",
    )
    .join("");
}
function walkPanels(p, base) {
  const discussions = (p.discussions || [])
    .map(
      (d) =>
        '<article class="reviewpost"><strong>第 ' +
        esc(d.round) +
        " 轮 · 工程阻塞</strong>" +
        d.questions
          .map(
            (q) => "<p>" + esc(role(q.from)) + "：" + esc(q.question) + "</p>",
          )
          .join("") +
        [
          ["product", d.pm],
          ["design", d.design],
          ["qa", d.qa],
        ]
          .map(
            ([k, v]) =>
              "<p>" + esc(role(k)) + "：" + esc(v.recommendation) + "</p>",
          )
          .join("") +
        "<p>CTO：" +
        esc(d.resolution.decision) +
        "</p></article>",
    )
    .join("");
  const rounds = [...(p.walkthroughs || []), ...(p.retrospectives || [])]
    .sort((a, b) => b.round - a.round || (b.revision || 0) - (a.revision || 0))
    .map(
      (w) =>
        '<article class="reviewpost"><strong>第 ' +
        esc(w.round) +
        " 轮 · " +
        esc(w.device) +
        (w.revision
          ? " · 第 " +
            esc(w.revision) +
            " 次补证 · 重评：" +
            esc(
              w.rechecked
                .map(
                  (k) =>
                    ({ verify: "QA", designWalk: "设计", productWalk: "PM" })[
                      k
                    ],
                )
                .join("、"),
            )
          : "") +
        (w.type === "retrospective" ? " · 停工后复盘（不计入签核）" : "") +
        '</strong><p class="hint path">受测源码：' +
        esc(w.source) +
        "</p>" +
        [w.design, w.product]
          .map(
            (r) =>
              "<p><strong>" +
              esc(role(r.employee)) +
              " · " +
              (w.type === "retrospective"
                ? r.verdict === "pass"
                  ? "复盘未发现阻断"
                  : "复盘发现待解决问题"
                : r.verdict === "pass"
                  ? "同意工程集成"
                  : "退回") +
              "</strong> " +
              esc(r.assessment) +
              "</p>" +
              r.observations
                .map(
                  (o) =>
                    "<p>" +
                    esc(o.id) +
                    " · " +
                    esc(
                      {
                        seen: "已观察",
                        issue: "有问题",
                        external_pending: "待外部实测",
                      }[o.result],
                    ) +
                    "：" +
                    esc(o.actual) +
                    "</p>",
                )
                .join(""),
          )
          .join("") +
        '<div class="shots">' +
        w.cases
          .map(
            (c, i) =>
              '<a target="_blank" rel="noopener" href="' +
              base +
              (w.type === "retrospective" ? "/retro-shots/" : "/walk-shots/") +
              w.round +
              "/" +
              i +
              '"><img loading="lazy" src="' +
              base +
              (w.type === "retrospective" ? "/retro-shots/" : "/walk-shots/") +
              w.round +
              "/" +
              i +
              '" alt="' +
              esc(c.requirement) +
              '">' +
              esc(c.id + " · " + c.requirement) +
              "</a>",
          )
          .join("") +
        "</div>" +
        journeyPanel(w, base) +
        "</article>",
    )
    .join("");
  return (
    panel(
      "工程师提问与团队回应",
      discussions || '<p class="empty">没有已完成的跨岗位会商记录。</p>',
    ) +
    panel(
      "候选版本走查",
      rounds ||
        '<p class="empty">暂无设计与产品走查签核。历史工程签核不算走查。</p>',
    )
  );
}
function resultPanel(o, base) {
  if (!o) return "";
  const states = {
    tested: "有本版测试记录",
    device_record: "有本版人工实测记录",
    external_pending: "待外部实测",
    pending: "待验证",
    invalid: "证据失效",
  };
  return panel(
    "目标与实测结果",
    '<div class="pad stack"><h3>' +
      esc(o.direction) +
      "</h3><small>" +
      esc(
        o.surface === "existing-ios"
          ? "目标位置：已有 iOS 宿主"
          : "目标位置：独立 iOS App",
      ) +
      "</small><p>" +
      esc(o.owner + "：" + o.next) +
      "</p>" +
      (o.question
        ? "<p><strong>待 CEO 决定：</strong>" + esc(o.question) + "</p>"
        : "") +
      o.goals
        .map(
          (g) =>
            "<div><strong>" +
            esc(g.target) +
            "</strong> · " +
            esc(states[g.status]) +
            (g.observed ? "<p>" + esc(g.observed) + "</p>" : "") +
            g.cases
              .map(
                (c) =>
                  '<a class="linkbtn" href="' +
                  base +
                  "/walk-shots/" +
                  g.round +
                  "/" +
                  c.index +
                  '">' +
                  esc(c.id) +
                  " 截图</a>",
              )
              .join(" ") +
            "</div>",
        )
        .join("") +
      (o.source
        ? "<small>" +
          esc((o.device || "") + " · 源码 " + o.source.slice(0, 12)) +
          "</small>"
        : "") +
      "<small>" +
      esc("增长：" + o.growth + (o.metric ? "。观察指标：" + o.metric : "")) +
      "</small></div>",
  );
}
function project() {
  const p = P,
    id = p.id,
    base = "/api/projects/" + id;
  let action = "";
  if (
    !end.has(p.phase) &&
    !p.busy &&
    p.autoDispatch &&
    p.automation?.status !== "paused"
  )
    action = badge(
      p.automation?.status === "waiting" ? "等待自动重试" : "已交给团队",
      "good",
    );
  else if ((!end.has(p.phase) || p.canRecheckArtwork) && !p.busy)
    action = btn(
      "run",
      p.canRecheckArtwork
        ? "重新检查原候选"
        : p.history.length || p.error
          ? "继续执行"
          : "派给团队",
      true,
      "run",
    );
  if (!p.busy && p.canLearn && !p.learning?.complete)
    action += btn("learn", p.learning ? "重试员工复盘" : "从本项目积累经验");
  if (p.busy) action = badge("后台执行中", "good");
  if (!p.busy && ["ready", "product_hold"].includes(p.phase))
    action += btn(
      "fit-review",
      p.phase === "ready" ? "反馈产品问题" : "补充证据并复核",
    );
  if (
    !p.busy &&
    p.phase === "blocked" &&
    !p.sourceDigest &&
    !p.storeStatus &&
    p.outcome?.surface !== "existing-ios"
  )
    action += btn("fit-review", "回答团队并继续");
  if (!p.busy && p.observationRequest)
    action += btn("observation", "补交同版实测", true);
  const tabs = [
    ["overview", "项目进度"],
    ["work", "员工工单"],
    ["collab", "设计与评审"],
    ["delivery", "交付与发布"],
  ];
  let body = "";
  if (tab === "overview") {
    const progress = p.history
      .slice()
      .reverse()
      .map(
        (h) =>
          `<div class="listrow"><span class="icoBox mint">${icon("check")}</span><div class="grow"><strong>${esc(stage(h.from))} → ${esc(stage(h.next))}</strong>${h.note ? `<p class="sub">${esc(h.note)}</p>` : ""}<small>第 ${h.attempt} 轮 · ${fmt(h.at)}</small></div></div>`,
      )
      .join("");
    body = `<div class="columns">${panel("交接进度", progress || '<div class="empty">方向已保存，派给团队后会显示第一份工单。</div>')}${panel("项目简报", `<div class="pad stack"><p>${esc(p.direction)}</p><p class="hint path">${esc(p.identity.bundleId)}<br>iOS ${esc(p.identity.version)}（${esc(p.identity.buildNumber)}）</p>${p.driver === "demo" ? note("演示使用固定岗位响应；代码集成和模拟器测试实际执行。") : ""}</div>`)}</div>`;
  }
  if (tab === "overview" && p.learning) {
    const rows = Object.entries(p.learning.people);
    body += panel(
      "员工经验复盘",
      '<div class="pad"><p>' +
        rows.filter(([, r]) => r.status === "learned").length +
        " 人留下经验；" +
        rows.filter(([, r]) => r.status === "no_lesson").length +
        " 人复盘后未提炼新经验；" +
        rows.filter(([, r]) => r.status === "no_work").length +
        " 人无本次交付。</p>" +
        rows
          .filter(([, r]) => r.status === "retry")
          .map(
            ([o, r]) =>
              "<p>" + esc(role(o)) + " 待重试：" + esc(r.error) + "</p>",
          )
          .join("") +
        '<a href="#team">查看员工经验与技能</a></div>',
    );
  }
  if (tab === "overview" && p.productFit)
    body =
      (p.productFit.demand
        ? panel(
            "需求假设 · " +
              {
                unknown: "未验证",
                supported: "有证据支持",
                contradicted: "已有反证",
              }[p.productFit.demand.verdict],
            '<div class="pad stack"><p>现有做法：' +
              esc(p.productFit.demand.baseline) +
              "</p><p>验证方法：" +
              esc(p.productFit.demand.experiment) +
              "</p><p>停止条件：" +
              esc(p.productFit.demand.stopIf) +
              "</p></div>",
          )
        : "") +
      panel(
        "产品目标 · " + (p.productFit.issues.length ? "待返工" : "已复核"),
        '<div class="pad stack">' +
          p.productFit.goals
            .map(
              (g) =>
                "<div><strong>" +
                esc(g.target) +
                "</strong><p>" +
                esc(g.value) +
                "</p><small>不能算成功：" +
                esc(g.proxy) +
                "</small></div>",
            )
            .join("") +
          "</div>",
      ) +
      body;
  if (
    tab === "overview" &&
    (p.walkthroughs?.length || p.retrospectives?.length)
  ) {
    const w = p.walkthroughs?.at(-1) || p.retrospectives.at(-1);
    body =
      panel(
        "实际做出了什么 · " +
          (w.type === "retrospective" ? "事后复盘，不计入签核" : "最近走查") +
          "（第 " +
          w.round +
          " 轮）",
        '<div class="pad stack"><p>' +
          esc(w.product.assessment) +
          "</p>" +
          w.product.observations
            .map(
              (o) =>
                "<p>" +
                esc(o.id) +
                " · " +
                esc(
                  {
                    seen: "已观察",
                    issue: "有问题",
                    external_pending: "待外部实测",
                  }[o.result],
                ) +
                "：" +
                esc(o.actual) +
                "</p>",
            )
            .join("") +
          '<button class="btn" data-tab="collab">查看候选截图、设计意见和作者回执</button></div>',
      ) + body;
  }
  if (tab === "overview" && p.attachments?.length)
    body += panel(
      "项目附件",
      '<ul class="attachment-list pad">' +
        p.attachments
          .map(
            (f) =>
              '<li><a href="' +
              base +
              "/attachments/" +
              encodeURIComponent(f.id) +
              '" download>' +
              esc(f.name) +
              "</a><small>" +
              esc(fileSize(f.size)) +
              " · 下载原件</small></li>",
          )
          .join("") +
        "</ul>",
    );
  if (tab === "overview") body = resultPanel(p.outcome, base) + body;
  if (
    tab === "overview" &&
    p.phase === "listed" &&
    p.outcome?.firstListedAt &&
    !p.outcome.invalid
  ) {
    const m = p.outcome.impact;
    body += panel(
      "上线后的实际观察",
      '<div class="pad stack">' +
        (m
          ? "<p>" +
            esc(
              m.cohort +
                "：比较值 " +
                m.baseline +
                "，观察值 " +
                m.value +
                " " +
                m.unit +
                "。" +
                m.start +
                " 至 " +
                m.end +
                "。来源：" +
                m.reference,
            ) +
            "</p>"
          : "") +
        '<form data-form="impact"><p>' +
        esc(p.outcome.metric) +
        '</p><label>统计群体和比较口径<input required maxlength="400" name="cohort"></label><label>单位<input required name="unit"></label><label>比较值<input required type="number" step="any" name="baseline"></label><label>观察值<input required type="number" step="any" name="value"></label><label>开始（本地时间）<input required type="datetime-local" name="start"></label><label>结束（本地时间）<input required type="datetime-local" name="end"></label><label>聚合报表出处<input required maxlength="400" name="reference"></label><button class="btn">记录观察</button></form></div>',
    );
  }
  if (tab === "work") {
    body = panel(
      "员工工单",
      p.tasks
        .map(
          (t, i) =>
            `<button class="listrow task" data-task="${esc(t.owner + "/" + t.key)}">${person(t.owner, i)}<span class="grow"><strong>${esc(jobs[t.kind] || t.kind)}</strong><small>${esc(t.botId ? t.botId + " / " + role(t.owner) : role(t.owner))} · ${fmt(t.started)}</small></span>${badge(t.state === "done" ? "已交付" : t.state === "error" ? "需重试" : p.busy ? "处理中" : "未完成", t.state === "done" ? "good" : "")}</button>`,
        )
        .join("") || '<p class="empty">团队接单后会显示独立工单。</p>',
    );
  }
  if (tab === "collab") {
    const design = p.design
      ? '<div class="pad"><div class="brandproof"><img src="' +
        base +
        '/design/icon" alt="项目 App 图标"><img src="' +
        base +
        '/design/illustration" alt="应用内插画"></div><p>' +
        esc(p.design.concept) +
        '</p><p class="hint">' +
        esc(p.design.layout) +
        "</p></div>"
      : '<p class="empty">此档案尚无独立设计资产。新项目由产品设计师交付。</p>';
    const reviews = p.comments
      .slice()
      .reverse()
      .map(
        (c) =>
          '<article class="reviewpost"><div class="rowhead"><strong>' +
          esc(c.pr === "ui" ? "客户端 PR" : "平台 PR") +
          " · 第 " +
          esc(c.round) +
          " 轮</strong>" +
          badge(
            c.receipt ? "作者已读" : "已通知作者",
            c.receipt ? "good" : "",
          ) +
          "</div><small>" +
          esc(role(c.from)) +
          " → " +
          esc(role(c.to)) +
          " · " +
          fmt(c.sentAt) +
          " · " +
          esc(c.head.slice(0, 8)) +
          "</small><p>" +
          esc(c.assessment) +
          "</p>" +
          c.findings.map((f) => "<p>• " + esc(f) + "</p>").join("") +
          (c.receipt
            ? '<p class="note">作者回执：' +
              esc(c.receipt.action) +
              " · " +
              fmt(c.receipt.readAt) +
              "</p>"
            : "") +
          "</article>",
      )
      .join("");
    body =
      walkPanels(p, base) +
      panel("设计师交付", design) +
      panel(
        "PR 评论与作者回执",
        reviews ||
          '<p class="empty">有评审意见后，这里会显示通知对象、提交版本和作者回执。</p>',
      );
  }
  if (tab === "delivery") {
    const checks = p.checks
      .map(
        (c, i) =>
          `<a target="_blank" rel="noopener" href="${base}/shots/${i}"><img loading="lazy" src="${base}/shots/${i}" alt="${esc(c.requirement)}">${esc(c.id + " · " + c.requirement)}</a>`,
      )
      .join("");
    body =
      panel(
        "验收与签核",
        `<div class="pad stack">${p.hasReport ? `<div class="actions">${link(base + "/report", "查看 CEO 报告")}${link(base + "/source", "下载受测源码")}${link(base + "/diff/ui", "客户端 PR")}${link(base + "/diff/core", "平台 PR")}</div><p>QA：${esc(p.qa)}</p><p>CTO：${esc(p.approval)}</p>` : '<p class="sub">集成并签核后，报告、两份 PR 和受测源码将在这里出现。</p>'}${checks ? `<p class="hint">${esc(p.device)} · 点击截图查看原图</p><div class="shots">${checks}</div>` : ""}</div>`,
      ) +
      panel(
        "本机文件",
        `<div class="pad stack"><p>项目档案</p><p class="hint path">${esc(p.projectDir)}</p>${p.repository ? `<p>本地 Git 仓库</p><p class="hint path">${esc(p.repository)}</p>` : ""}<p class="hint">工作台不会把代码自动推送到 GitHub。</p></div>`,
      ) +
      panel(
        "App Store 发布",
        `<div class="pad stack">${release(p, base)}</div>`,
      );
  }
  return `<a class="back" href="#projects">‹ 返回项目档案</a>${head(p.title, "第 " + p.attempt + " 轮 · " + (p.driver === "demo" ? "演示项目" : p.purpose === "trial" ? "交付演练" : "正式项目"), action)}<div class="actions">${roomLink(p.id)} ${roomLink(p.id, true)}</div><div class="meta">${stateBadge(p)} <span class="tiny">${esc(p.id)}</span></div>${p.error || p.reason ? `<div class="err">${esc(p.error || p.reason)}</div>` : ""}<div class="tabs">${tabs.map(([k, t]) => `<button class="${tab === k ? "sel" : ""}" data-tab="${k}" aria-pressed="${tab === k}">${t}${k === "work" ? " (" + p.tasks.length + ")" : ""}</button>`).join("")}</div>${body}`;
}
function release(p, base) {
  if (p.driver === "demo")
    return note(
      "演示项目保留在本机，不会向 Apple 上传。正式项目需使用你自己的 Bundle ID 和签名。",
    );
  const gate = p.deviceGate,
    verified = !!(
      p.sourceDigest && gate?.confirmation?.source === p.sourceDigest
    );
  const proof = gate
    ? '<div class="note"><strong>真机验收 · ' +
      (verified ? "已记录" : "待验证") +
      "</strong><p>" +
      esc(gate.requirement) +
      "</p>" +
      (verified
        ? "<p>" + esc(gate.confirmation.evidence) + "</p>"
        : p.sourceDigest &&
            !["product_review", "product_hold"].includes(p.phase)
          ? btn("device-proof", "记录本版真机结果")
          : "") +
      "</div>"
    : "";
  if (p.busy) return proof + note("操作进行中，状态将自动刷新。");
  let a = "";
  if (p.phase === "ready") a = btn("sign", "签名并导出 IPA");
  if (["signed", "prepared"].includes(p.phase))
    a += btn("prepare", "填写商店资料");
  if (
    p.purpose !== "trial" &&
    ["prepared", "uploaded"].includes(p.phase) &&
    (!gate || verified)
  )
    a +=
      link(base + "/manifest", "核对发布清单") +
      btn(
        p.phase === "prepared" ? "upload" : "submit",
        p.phase === "prepared" ? "批准上传至 Apple" : "批准提交 Apple 审核",
        true,
      );
  if (
    ["uploading", "uploaded", "submitting", "submitted", "listed"].includes(
      p.phase,
    )
  )
    a += btn("sync", "同步 Apple 状态");
  return (
    proof +
    `<p>${esc(p.listing?.summary || "验收完成后可准备签名和商店资料。")}</p>${p.storeStatus ? `<p class="hint">Apple：${esc(p.storeStatus.versionState)} · ${fmt(p.storeStatus.checkedAt)}</p>` : ""}<div class="actions">${a}</div>`
  );
}
function releaseDialog(a) {
  const p = P;
  let content = "";
  if (a === "sign")
    content =
      field("team", "Apple Team ID", D.releaseAccount.team) +
      '<p class="hint">使用这台 Mac 的分发签名，只生成本地 IPA。</p>';
  if (a === "prepare")
    content =
      field("supportURL", "支持网站", "", "url") +
      field("privacyURL", "隐私政策网址", "", "url") +
      `<div class="pair">${field("firstName", "审核联系人名")}${field("lastName", "审核联系人姓")}</div>` +
      field("email", "联系邮箱", D.releaseAccount.email, "email") +
      field("phone", "联系电话") +
      field("whatsNew", "版本更新说明", "", "text", false) +
      '<label class="check"><input type="checkbox" name="releaseAfterApproval">Apple 审核通过后自动发布</label>';
  if (["upload", "submit"].includes(a))
    content = `<p>${esc(p.title)} · ${esc(p.identity.bundleId)} · ${esc(p.identity.version)} (${esc(p.identity.buildNumber)})</p><p class="hint path">当前清单 SHA-256：${esc(p.releaseHash)}</p>${link("/api/projects/" + p.id + "/manifest", "打开当前发布清单")}<label class="check"><input type="checkbox" name="confirm" required>我已核对清单，批准此次${a === "upload" ? "上传" : "提交审核"}。</label>`;
  const title = {
    sign: "签名并导出 IPA",
    prepare: "准备商店资料",
    upload: "上传至 Apple",
    submit: "提交 Apple 审核",
  }[a];
  dialog(
    title,
    `<form data-form="release" data-action="${a}" data-hash="${esc(p.releaseHash)}">${content}<button class="btn primary">${title}</button></form>`,
  );
}
function render() {
  const r = route();
  const selected =
    r.key === "mission" ? "bots" : r.key === "project" ? "projects" : r.key;
  for (const a of document.querySelectorAll("#rail a[href]")) {
    const on =
      a.getAttribute("href") === "#" + selected && !a.matches(".brand");
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  $("#crumb").textContent =
    "工作区  /  " +
    (r.key === "project"
      ? "项目档案  /  项目详情"
      : labels[r.key] || "工作总览");
  view.innerHTML =
    r.key === "room" && P
      ? roomPage()
      : r.key === "mission" && P
        ? missionView()
        : r.key === "project" && P
          ? project()
          : (
              {
                bots: botBoard,
                home,
                projects,
                team,
                decisions,
                apple: accountPage,
                settings: settingsPage,
              }[r.key] || home
            )();
}
async function refresh(full = true) {
  const t = ++ticket,
    r = route();
  try {
    const [d, p] = await Promise.all([
      api("desk"),
      r.key === "room"
        ? api("rooms/" + r.id)
        : r.key === "project"
          ? api("projects/" + r.id)
          : r.key === "mission"
            ? api("missions/" + r.id)
            : Promise.resolve(null),
    ]);
    if (t !== ticket) return;
    tab = ["overview", "collab", "work", "delivery"].includes(r.section)
      ? r.section
      : "overview";
    const changed = JSON.stringify([d, p]) !== JSON.stringify([D, P]);
    D = d;
    P = p;
    $("#health").className = "health";
    $("#health").innerHTML = "<i></i>本机服务运行中";
    if (
      full ||
      (changed && !["settings", "apple"].includes(r.key) && !modal.open)
    )
      render();
    else if (r.key === "apple" && $("#mail-status"))
      $("#mail-status").innerHTML = mailboxState();
  } catch (e) {
    if (t !== ticket) return;
    $("#health").className = "health off";
    $("#health").textContent = "连接异常";
    if (full)
      view.innerHTML = note(
        e.message + "。请确认本机服务已启动，或返回工作总览。",
      );
  }
}
async function go(id) {
  if (modal.open) modal.close();
  if (location.hash === "#project/" + id) await refresh();
  else location.hash = "project/" + id;
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("button");
  if (!el) return;
  const { act, tab: next, task } = el.dataset;
  if (next) {
    location.hash = "project/" + P.id + "/" + next;
    return;
  }
  if (!act && !task) return;
  try {
    if (
      [
        "seed-bots",
        "new-bot",
        "edit-bot",
        "start-bot",
        "stop-bot",
        "new-mission",
        "register-repo",
        "answer-bot",
      ].includes(act)
    )
      return await botClick(act, el.dataset.id);
    if (act?.startsWith("room-"))
      return await roomClick(act.slice(5), el.dataset.thread);
    if (act === "close") return modal.close();
    if (act === "academy")
      return dialog("公司能力库", capabilityLibrary(await api("academy")));
    if (act === "sync-library" || act === "study-team") {
      el.disabled = true;
      tell(
        act === "sync-library"
          ? "正在同步技能并探测 MCP。"
          : "员工正在学习，完成的作业会保留。",
      );
      const result = await api(
        "academy/" + (act === "sync-library" ? "sync" : "study"),
        {},
      );
      dialog("公司能力库", capabilityLibrary(await api("academy")));
      const failures = Object.entries(result).filter(([, x]) => x?.error);
      return tell(
        failures.length
          ? "部分岗位待重试：" + failures.map(([k]) => role(k)).join("、")
          : "已完成，可在员工档案查看。",
      );
    }
    if (act === "employee")
      return dialog(
        role(el.dataset.owner) + " · 员工档案",
        employeeFile(
          ...(await Promise.all([
            api("people/" + el.dataset.owner),
            api("academy"),
          ])),
        ),
      );
    if (act === "learn") {
      el.disabled = true;
      await api("projects/" + P.id + "/learn", {});
      await refresh();
      return tell("已安排员工复盘；不改变项目签核。");
    }
    if (act === "mailtest" || act === "mailcheck") {
      el.disabled = true;
      const r = await api(
        "review-mail/" + (act === "mailtest" ? "test" : "check"),
        {},
      );
      await refresh();
      return tell(
        act === "mailtest"
          ? "已通过 TLS 只读打开收件箱。"
          : r.enabled === false
            ? "监听尚未开启。"
            : "检查完成。",
      );
    }
    if (act === "stop")
      return dialog(
        "停止本机服务",
        '<form data-form="stop"><p>公司档案会保留。下次双击启动器即可重新打开；正在执行项目时不能停止服务。</p><button class="btn">确认停止服务</button></form>',
      );
    if (act === "observation")
      return dialog(
        "补交同版实测",
        '<form data-form="observation" data-project="' +
          esc(P.id) +
          '" data-source="' +
          esc(P.observationRequest.source) +
          '"><p>' +
          esc(P.observationRequest.detail) +
          '</p><label>设备、版本、步骤及实际观察<textarea name="report" required maxlength="16000"></textarea></label><p class="hint">保留原退回，交原评审人员复查。</p><button class="btn primary">交回原评审人</button></form>',
      );
    if (act === "fit-review")
      return dialog(
        "交回产品团队复核",
        '<form data-form="fit-review"><label>用户要完成什么？当前方案差在哪里？<textarea required name="feedback" maxlength="4000">' +
          esc(P.productFeedback || "") +
          '</textarea></label><label>用户观察（如有）<textarea name="marketEvidence" maxlength="12000"></textarea></label><label>技术实测记录（如有）<textarea name="evidence" maxlength="12000" placeholder="写明设备、版本、步骤、实际落点；不要填写私人聊天信息。"></textarea></label><p class="hint">仅复核本项目。若决定更换目标，请在新项目中明确新的范围。</p><button class="btn primary">提交团队复核</button></form>',
      );
    if (act === "device-proof")
      return dialog(
        "记录真机结果",
        '<form data-form="device-proof" data-source="' +
          esc(P.sourceDigest) +
          '"><p>' +
          esc(P.deviceGate.requirement) +
          '</p><label>设备、版本、实测步骤与成功结果<textarea required maxlength="4000" name="evidence"></textarea></label>' +
          (P.deviceGate.goals || [])
            .map(
              (g, i) =>
                "<label>" +
                esc(g.target) +
                '<select name="outcome_' +
                i +
                '" required><option value="">选择实际结果</option><option value="unverified">未验证</option><option value="proxy">仅完成中间步骤</option><option value="reached">已到达目标</option></select><textarea required maxlength="1000" name="observed_' +
                i +
                '" placeholder="记录观察到的最终状态"></textarea></label>',
            )
            .join("") +
          '<label class="check"><input type="checkbox" required>上述要求已在这个版本逐项真实验证</label><button class="btn primary">保存本版通过记录</button></form>',
      );
    if (act === "new") return newDialog();
    if (act === "memo")
      return dialog(
        "记录公司决定",
        '<form data-form="memo"><label>决定内容<textarea name="text" required maxlength="4000" placeholder="以后立项时都要遵循什么原则？"></textarea></label><button class="btn primary">保存决定</button></form>',
      );
    if (task) {
      const t = P.tasks.find((t) => t.owner + "/" + t.key === task);
      const details = await api("projects/" + P.id + "/tasks/" + task);
      return dialog(
        jobs[t.kind] || t.kind,
        `<p class="hint">${esc(t.botId ? t.botId + " / " + role(t.owner) : role(t.owner))} · ${esc(t.model || "尚未交付")}${t.effort ? " · 推理：" + esc(t.effort === "provider" ? "由服务决定" : t.effort) : ""}</p>${t.error ? note(t.error) : ""}${details.experienceUse?.length ? "<h3>跨项目经验取舍</h3>" + details.experienceUse.map((u) => "<p>" + (u.status === "applied" ? "已采用" : "不适用") + "：" + esc(u.reason) + (u.quote ? " · " + esc(u.quote) : "") + "</p>").join("") : ""}${details.toolUse?.length ? "<h3>技能与工具实用记录</h3>" + details.toolUse.map((x) => "<p>" + esc(x.id) + " · " + esc(x.resource) + " · " + esc({ called: "已调用", read: "已查阅", unavailable: "未获得结果" }[x.status]) + "</p>").join("") : ""}<h3>岗位交付</h3><pre>${esc(details.output ? JSON.stringify(details.output, null, 2) : "等待员工交付")}</pre><details><summary>查看任务输入</summary><pre>${esc(JSON.stringify(details.input, null, 2))}</pre></details>`,
      );
    }
    if (act === "demo") {
      el.disabled = true;
      const x = await api("projects", { demo: true });
      return go(x.id);
    }
    if (["sign", "prepare", "upload", "submit"].includes(act))
      return releaseDialog(act);
    if (act === "run" || act === "sync") {
      el.disabled = true;
      await api("projects/" + P.id + "/" + act, {});
      tell(
        act === "run" ? "已派给团队，可关闭浏览器。" : "正在同步 Apple 状态。",
      );
      await refresh();
    }
  } catch (e) {
    el.disabled = false;
    failure(e);
  }
});
document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.matches("form[data-form]")) return;
  e.preventDefault();
  const formData = new FormData(f),
    fields = Object.fromEntries(formData),
    submit = f.querySelector('button:not([type="button"])');
  submit.disabled = true;
  try {
    const type = f.dataset.form;
    if (type === "room-message") {
      await api("rooms/" + f.dataset.address, {
        ...fields,
        requestId: f.dataset.request,
        parent: f.dataset.parent || null,
      });
      modal.close();
      await refresh();
      tell("消息已送入项目对话。");
      return;
    }
    if (type.startsWith("bot-")) return await botSubmit(type, f, formData);
    if (type === "observation") {
      await api("projects/" + f.dataset.project + "/observation", {
        source: f.dataset.source,
        report: fields.report,
      });
      modal.close();
      await refresh();
      tell("已交回原评审人复查。");
    }
    if (type === "impact") {
      await api("projects/" + P.id + "/impact", {
        ...fields,
        sourceDigest: P.sourceDigest,
        start: new Date(fields.start).toISOString(),
        end: new Date(fields.end).toISOString(),
        value: Number(fields.value),
        baseline: Number(fields.baseline),
      });
      await refresh();
      tell("已记录该版本的聚合观察。");
    }
    if (type === "account") {
      await api("release-account", {
        ...fields,
        enabled: fields.enabled === "on",
        clearPassword: fields.clearPassword === "on",
      });
      await refresh();
      tell("提审账号已保存。");
    }
    if (type === "stop") {
      await api("stop", {});
      modal.close();
      document.querySelector("#health").className = "health off";
      document.querySelector("#health").textContent = "服务已停止";
      view.innerHTML = note(
        "本机服务已停止。请双击「启动 EVE.command」重新打开工作台。",
      );
      return;
    }
    if (type === "new") {
      $("#form-error").textContent = "";
      submit.textContent = formData.has("attachments")
        ? "正在读取附件并创建项目…"
        : "正在创建项目…";
      formData.set(
        "botTeam",
        JSON.stringify(
          Object.fromEntries(
            [...f.querySelectorAll("select[data-lane]")]
              .filter((x) => x.value)
              .map((x) => [x.dataset.lane, x.value]),
          ),
        ),
      );
      const x = await api("projects", formData);
      await go(x.id);
      tell("目标已交给团队，可以关闭页面。");
    }
    if (type === "memo") {
      await api("decisions", fields);
      modal.close();
      await refresh();
      tell("公司决定已保存。");
    }
    if (type === "elective") {
      const owner = f.dataset.owner;
      await api("academy/study", { owner, course: fields.course });
      dialog(
        role(owner) + " · 员工档案",
        employeeFile(
          ...(await Promise.all([api("people/" + owner), api("academy")])),
        ),
      );
      tell("该版本课程已完成。");
    }
    if (type === "settings") {
      fields.roles = Object.fromEntries(
        Object.keys(D.roster).map((id) => {
          const model = fields["model_" + id],
            effort = fields["effort_" + id];
          delete fields["model_" + id];
          delete fields["effort_" + id];
          return [id, { model, effort }];
        }),
      );
      await api("settings", fields);
      await refresh();
      tell("模型连接已保存。");
    }
    if (type === "device-proof") {
      await api("projects/" + P.id + "/device-verification", {
        source: f.dataset.source,
        evidence: fields.evidence,
        results: P.deviceGate.goals?.map((g, i) => ({
          ...g,
          outcome: fields["outcome_" + i],
          observed: fields["observed_" + i],
        })),
      });
      modal.close();
      await refresh();
      tell("本版真机结果已保存。");
    }
    if (type === "fit-review") {
      await api("projects/" + P.id + "/product-review", fields);
      modal.close();
      await refresh();
      tell("已交回产品团队复核。");
    }
    if (type === "release") {
      await api("projects/" + P.id + "/" + f.dataset.action, {
        ...fields,
        confirm: fields.confirm === "on",
        releaseAfterApproval: fields.releaseAfterApproval === "on",
        approve: f.dataset.hash,
      });
      modal.close();
      await refresh();
      tell("操作已提交。");
    }
  } catch (e) {
    failure(e);
  } finally {
    if (f.dataset.form === "new") submit.textContent = "交给团队执行";
    submit.disabled = false;
  }
});
window.addEventListener("hashchange", () => {
  if (modal.open) modal.close();
  window.scrollTo(0, 0);
  refresh();
});
window.addEventListener("focus", () => refresh(false));
setInterval(() => {
  if (!document.hidden && !modal.open) refresh(false);
}, 3000);
refresh();
