const rights = {
    lead: "立项",
    write: "创作",
    review: "评审",
    verify: "验收",
    "product-walk": "产品走查",
    "design-walk": "设计走查",
    approve: "批准 iOS 集成",
  },
  phaseText = {
    ios: "转入 iOS 项目",
    working: "执行中",
    ceo: "需要 CEO 答复",
    delivered: "已验收交付",
    drafted: "草稿已交付",
  },
  formatText = {
    auto: "由负责人判断",
    ios: "iOS App",
    repository: "已有仓库（原分支）",
    module: "可测试的 JS 函数",
    document: "独立审读的文档",
    draft: "单人文稿（未独立审读）",
  };
const actionText = {
  staff: "按目标组队",
  route: "选择交付方式",
  consult: "征询同事",
  reply: "回复咨询",
  plan: "制定验收条件",
  send: "发消息",
  propose: "提交候选",
  return: "退回",
  pass_review: "评审通过",
  verify: "执行验收",
  pass_walk: "走查通过",
  brief: "提交开发前方案",
  finish: "交付",
  ask_ceo: "请 CEO 决定",
  answer: "CEO 答复",
  draft: "交付草稿",
};
function botButton(action, title, id) {
  return (
    '<button class="btn" data-act="' +
    action +
    '" data-id="' +
    esc(id) +
    '">' +
    esc(title) +
    "</button>"
  );
}
function botBoard() {
  const bots = D.bots || [],
    ms = D.missions || [];
  return (
    head(
      "Bot 团队",
      "写下希望拿到的结果，由负责人组队。每个 Bot 有自己的身份、技能、模型和收件箱。",
      btn("new-mission", "交给团队一个目标", true, "plus"),
    ) +
    panel(
      "我的 Bot",
      bots
        .map(
          (b) =>
            '<div class="listrow"><div class="grow"><strong>' +
            esc(b.name) +
            "</strong><small>" +
            esc(b.id) +
            " · " +
            esc(b.grants.map((g) => rights[g]).join("、")) +
            " · " +
            esc(
              (b.effectiveModel || b.model || D.settings.model) +
                " · " +
                (b.effectiveEffort || D.settings.effort),
            ) +
            "</small></div>" +
            badge(
              b.online ? "在线 · " + b.pid : b.enabled ? "待启动" : "已停用",
              b.online ? "good" : "",
            ) +
            botButton("edit-bot", "档案", b.id) +
            botButton(
              b.online ? "stop-bot" : "start-bot",
              b.online ? "停止" : "启动",
              b.id,
            ) +
            "</div>",
        )
        .join("") ||
        '<p class="empty">可以直接提交目标，首次将建立起步团队；也可以先添加自己的 Bot。</p>',
      (bots.length ? "" : btn("seed-bots", "创建起步团队")) +
        btn("new-bot", "添加 Bot"),
    ) +
    panel(
      "已有项目",
      (D.repositories || [])
        .map(
          (h) =>
            '<div class="listrow"><div class="grow"><strong>' +
            esc(h.id) +
            " · " +
            esc(h.branch) +
            "</strong><small>" +
            esc(h.dir) +
            "</small></div></div>",
        )
        .join("") ||
        '<p class="empty">登记一次本机仓库，以后派目标时即可选择原项目。</p>',
      btn("register-repo", "登记本机项目"),
    ) +
    panel(
      "团队目标",
      ms
        .slice()
        .sort((a, b) => b.created.localeCompare(a.created))
        .map(
          (m) =>
            '<a class="listrow" href="#mission/' +
            esc(m.id) +
            '"><div class="grow"><strong>' +
            esc(m.goal) +
            "</strong><small>" +
            esc(formatText[m.format]) +
            " · " +
            esc(m.lead) +
            "</small></div>" +
            (m.nativeProject && D.projects.some((p) => p.id === m.nativeProject)
              ? stateBadge(D.projects.find((p) => p.id === m.nativeProject))
              : badge(
                  m.resultValid === false ? "交付已失效" : phaseText[m.phase],
                )) +
            "</a>",
        )
        .join("") || '<p class="empty">还没有目标。</p>',
    ) +
    panel(
      "iOS 产品项目",
      '<div class="pad"><p>需要 App、模拟器走查和上架时，选择 iOS 工作流，可为每个岗位指定 Bot。</p>' +
        btn("new", "新建 iOS 项目") +
        "</div>",
    )
  );
}
function missionView() {
  const s = P;
  const delivery = s.delivery,
    reply = delivery?.reply;
  const version = (v) =>
    '<div class="pad"><strong>第 ' +
    v.version +
    " 版</strong> · " +
    esc(v.author) +
    " → " +
    esc(v.reviewer) +
    '<p class="hint">' +
    esc(v.source) +
    "</p>" +
    (v.verification
      ? "<p>" +
        esc(v.verification.by) +
        " · " +
        esc(v.verification.engine) +
        " · " +
        (v.verification.passed ? "通过" : "失败") +
        "</p><pre>" +
        esc(JSON.stringify(v.verification.checks, null, 2)) +
        "</pre>"
      : "") +
    "</div>";
  return (
    head(
      s.goal,
      formatText[s.format] +
        " · " +
        (s.resultValid === false
          ? "交付已失效"
          : s.native
            ? stage(s.native.phase)
            : phaseText[s.phase]),
      '<div class="actions">' +
        roomLink(s.id) +
        roomLink(s.id, true) +
        '<a class="btn" href="#bots">回团队</a></div>',
    ) +
    (s.repository
      ? panel(
          "交付位置",
          '<div class="pad">' +
            esc(s.repository.dir) +
            " · " +
            esc(s.repository.branch) +
            "<p>基线：" +
            esc(s.repository.head) +
            "</p></div>",
        )
      : "") +
    (s.attachments?.length
      ? panel(
          "项目附件",
          '<div class="pad">' +
            s.attachments
              .map(
                (f) =>
                  '<a class="btn" download href="/api/missions/' +
                  esc(s.id) +
                  "/attachments/" +
                  esc(f.id) +
                  '">' +
                  esc(f.name) +
                  "</a>",
              )
              .join(" ") +
            "</div>",
        )
      : "") +
    (s.nativeProject
      ? panel(
          "iOS 项目",
          (s.native
            ? stateBadge(s.native) +
              (s.native.error || s.native.reason
                ? note(s.native.error || s.native.reason)
                : "")
            : "") +
            '<div class="pad"><a class="btn primary" href="#project/' +
            esc(s.nativeProject) +
            '">查看实际进度、工单和交付结果</a></div>',
        )
      : "") +
    (reply
      ? panel(
          reply.kind === "observation" ? "需要实际观察" : "需要你的决定",
          '<div class="pad">' +
            note(reply.prompt) +
            btn("answer-bot", "在原工单答复", true) +
            "</div>",
        )
      : "") +
    panel(
      "交付结果",
      '<div class="pad"><p>' +
        esc(
          delivery?.summary ||
            s.result?.summary ||
            (s.phase === "ios"
              ? "以关联 iOS 项目的验收及商店回执为准。"
              : "尚未交付"),
        ) +
        "</p>" +
        (s.resultValid === false
          ? note("交付文件或验收凭据已改变，不能沿用旧版签核。 ")
          : delivery?.artifact
            ? '<a class="btn primary" download href="/api/missions/' +
              esc(s.id) +
              '/artifact">下载交付文件</a>'
            : "") +
        "</div>",
    ) +
    (s.staffing?.assigned
      ? panel(
          "本项目团队",
          '<div class="pad"><p>' +
            esc(s.staffing.reason) +
            "</p><p>" +
            esc(s.lead) +
            " · 负责人</p>" +
            s.staffing.assignments
              .map((a) => "<p>" + esc(a.bot) + " · " + esc(a.duty) + "</p>")
              .join("") +
            "</div>",
        )
      : "") +
    panel(
      "验收条件",
      '<div class="pad">' +
        ((delivery?.goals?.length
          ? delivery.goals.map(
              (g) =>
                "<p>" +
                esc(g.target) +
                " · " +
                esc(
                  {
                    tested: "模拟器实测通过",
                    device_record: "有真机记录",
                    pending: "待验",
                    external_pending: "等待外部实测",
                    invalid: "证据已失效",
                  }[g.status],
                ) +
                "</p>",
            )
          : s.criteria.map((c) => "<p>" + esc(c.id + " · " + c.target) + "</p>")
        ).join("") || "尚未立项") +
        "</div>",
    ) +
    (s.briefs
      ? panel(
          "开发前方案",
          '<div class="pad">' +
            Object.entries(s.briefs)
              .map(
                ([role, b]) =>
                  "<p><strong>" +
                  esc(b.by) +
                  "</strong> · " +
                  esc(b.note) +
                  "</p>" +
                  b.items
                    .map(
                      (i) =>
                        "<p>" +
                        esc(i.criterion + " · " + i.expectation) +
                        "</p>",
                    )
                    .join(""),
              )
              .join("") +
            "</div>",
        )
      : "") +
    (s.needsHostWalks && s.verification?.passed
      ? panel(
          "原 App 界面走查",
          '<div class="pad">' +
            ["product", "design"]
              .map(
                (r) =>
                  "<p><strong>" +
                  esc(s.walkers[r]) +
                  "</strong> · " +
                  (s.hostWalks?.[r]
                    ? (s.hostWalks[r].passed ? "通过" : "退回") +
                      "：" +
                      esc(s.hostWalks[r].note)
                    : "待走查") +
                  "</p>",
              )
              .join("") +
            s.verification.checks
              .map(
                (t) =>
                  "<p>" +
                  esc(t.criterion + " · " + t.reason) +
                  "</p>" +
                  t.frames
                    .map(
                      (f) =>
                        '<a class="btn" target="_blank" rel="noopener" href="/api/missions/' +
                        esc(s.id) +
                        "/frames/" +
                        esc(f.hash) +
                        '">第 ' +
                        Number(f.step) +
                        " 步的实测画面</a>",
                    )
                    .join(" "),
              )
              .join("") +
            "</div>",
        )
      : "") +
    (s.candidate
      ? panel(
          "候选与检查",
          version({ ...s.candidate, verification: s.verification }) +
            (s.versions || []).slice().reverse().map(version).join(""),
        )
      : "") +
    panel(
      "团队交接",
      s.history
        .slice()
        .reverse()
        .map(
          (h) =>
            '<div class="listrow"><div class="grow"><strong>' +
            esc(h.from) +
            " · " +
            esc(actionText[h.type] || h.type) +
            "</strong><p>" +
            esc(h.text) +
            "</p><small>" +
            esc(h.to || "") +
            " " +
            fmt(h.at) +
            "</small></div></div>",
        )
        .join("") || '<p class="empty">等待首封工单。</p>',
    )
  );
}
async function botClick(act, id) {
  if (act === "register-repo") {
    dialog(
      "登记本机项目",
      '<form data-form="bot-repository"><label>已有 iOS 项目的本机 Git 根目录<input name="path" placeholder="/Users/…/MyApp" autocomplete="off"></label><button type="button" class="btn" data-inspect>识别当前分支和 App</button><details><summary>其他项目或自定义范围</summary><label>维护者提供的 JSON 配置<input type="file" name="recipe" accept=".json,application/json"></label><p><a href="/api/repositories/example" download>命令行配置示例</a> · <a href="/api/repositories/ios-example" download>iOS 配置示例</a></p></details><p class="hint">核对下面的目录、分支和文件范围。iOS 走查仅使用离线合成数据，所选源码和模拟器画面将交给本项目员工所用的模型。</p><pre data-preview></pre><button type="submit" class="btn primary" disabled>登记所示范围</button></form>',
    );
    const form = document.querySelector('form[data-form="bot-repository"]'),
      preview = form.querySelector("[data-preview]"),
      submit = form.querySelector("[type=submit]");
    let rev = 0;
    const clear = () => {
      rev++;
      delete form.dataset.recipe;
      submit.disabled = true;
      preview.textContent = "";
      return rev;
    };
    async function show(load) {
      const r = clear();
      try {
        const p = await load();
        if (r !== rev) return;
        if (!p.dir || !p.branch || !Array.isArray(p.checks))
          throw Error("缺少目录、分支或验收入口");
        preview.textContent = JSON.stringify(p, null, 2);
        form.dataset.recipe = JSON.stringify(p);
        submit.disabled = false;
      } catch (e) {
        if (r === rev) preview.textContent = e.message;
      }
    }
    form.elements.path.oninput = clear;
    form.querySelector("[data-inspect]").onclick = () =>
      show(() =>
        api("repositories/inspect", { dir: form.elements.path.value.trim() }),
      );
    form.elements.recipe.onchange = () =>
      show(async () => {
        const f = form.elements.recipe.files[0];
        if (!f || f.size > 60000) throw Error("请选择小于 60 KB 的项目配置");
        return JSON.parse(await f.text());
      });
    return;
  }
  if (act === "seed-bots") {
    await api("bots/seed", {});
    await refresh();
    return;
  }
  if (act === "start-bot" || act === "stop-bot") {
    await api(
      "bots/" + id + "/" + (act === "start-bot" ? "start" : "stop"),
      {},
    );
    await refresh();
    return;
  }
  if (act === "new-bot" || act === "edit-bot") {
    const info = id ? await api("bots/" + id) : null,
      b = info?.profile || {};
    dialog(
      b.name || "添加 Bot",
      '<form data-form="bot-profile" data-id="' +
        esc(id || "") +
        '">' +
        (id
          ? ""
          : field("id", "唯一编号（小写英文开头，可含数字和短横）", "") +
            field("name", "名字", "")) +
        '<label>技能与职责<textarea name="skills" required maxlength="1600">' +
        esc(b.skills || "") +
        "</textarea></label>" +
        (id
          ? ""
          : "<fieldset><legend>可以承担</legend>" +
            Object.entries(rights)
              .map(
                ([v, n]) =>
                  '<label><input type="checkbox" name="grants" value="' +
                  v +
                  '"> ' +
                  n +
                  "</label>",
              )
              .join("") +
            "</fieldset>") +
        field("model", "模型（留空继承设置）", b.model || "", "text", false) +
        '<label>推理强度<select name="effort">' +
        ["", "low", "medium", "high", "provider"]
          .map(
            (v) =>
              '<option value="' +
              v +
              '" ' +
              (v === b.effort ? "selected" : "") +
              ">" +
              esc(v || "继承设置") +
              "</option>",
          )
          .join("") +
        '</select></label><button class="btn primary">保存</button></form>' +
        (info
          ? "<h3>已参与的目标</h3>" +
            info.memory
              .map(
                (m) =>
                  "<p>" +
                  esc(
                    (formatText[m.format] || m.format) +
                      " · " +
                      (phaseText[m.outcome] || m.outcome) +
                      " · " +
                      (m.method || m.actions.join("、")),
                  ) +
                  "</p>",
              )
              .join("")
          : ""),
    );
    return;
  }
  if (act === "new-mission") {
    const active = D.bots.filter((b) => b.enabled);
    const hosts = (D.repositories || [])
      .map(
        (h) =>
          '<option value="' +
          esc(h.id) +
          '">' +
          esc(h.id + " · " + h.branch + " · " + h.dir) +
          "</option>",
      )
      .join("");
    dialog(
      "交给团队一个目标",
      '<form data-form="bot-goal"><label>希望得到什么结果？<textarea name="goal" maxlength="4000" placeholder="也可以直接添加 PRD"></textarea></label><label>交付到哪个项目？<select name="repository"><option value="">由负责人判断</option>' +
        hosts +
        '</select></label><label>项目附件（选填）<input type="file" name="attachments" multiple accept=".pdf,.docx,.md,.txt"></label><p class="hint">最多 5 份，合计不超过 10 MB；正文只用于本项目。</p><details><summary>调整交付物或团队（可选）</summary><label>交付物<select name="format">' +
        Object.entries(formatText)
          .filter(([k]) => !["ios", "repository"].includes(k))
          .map(([v, n]) => '<option value="' + v + '">' + n + "</option>")
          .join("") +
        '</select></label><label>负责人<select name="lead"><option value="">自动选择负责人</option>' +
        active
          .filter((b) => b.grants.includes("lead"))
          .map(
            (b) =>
              '<option value="' + esc(b.id) + '">' + esc(b.name) + "</option>",
          )
          .join("") +
        '</select></label><fieldset><legend>团队成员</legend><label><input type="checkbox" name="manual"> 由我限定可参与人员</label><div data-team-options hidden>' +
        active
          .map(
            (b) =>
              '<label><input type="checkbox" name="members" checked value="' +
              esc(b.id) +
              '"> ' +
              esc(b.name) +
              "</label>",
          )
          .join("") +
        '</div></fieldset></details><label><input type="checkbox" name="trial"> iOS 交付演练（禁止上传或送审）</label><p class="hint">默认由负责人选择交付方式。单人文稿可由负责人独立交稿。需要验收时，作者、评审和 QA 必须是不同的人。提交后会启动实际参与项目的成员。</p><button class="btn primary">开始执行</button></form>',
    );
    const form = document.querySelector('form[data-form="bot-goal"]');
    form.elements.repository.onchange = () => {
      form.elements.format.disabled = Boolean(form.elements.repository.value);
    };
    form.elements.manual.onchange = () => {
      form.querySelector("[data-team-options]").hidden =
        !form.elements.manual.checked;
    };
    return;
  }
  if (act === "answer-bot") {
    const r = P.delivery.reply;
    dialog(
      r.kind === "observation" ? "提交同版实测" : "答复团队",
      '<form data-form="bot-answer" data-mission="' +
        esc(P.id) +
        '" data-kind="' +
        esc(r.kind) +
        '" data-ticket="' +
        esc(r.ticket || "") +
        '"><p>' +
        esc(r.prompt) +
        "</p><label>" +
        (r.kind === "observation" ? "设备、版本、步骤及实际观察" : "答复") +
        '<textarea required name="answer" maxlength="' +
        (r.kind === "observation" ? 16000 : 4000) +
        '"></textarea></label>' +
        (r.kind === "decision"
          ? '<label>用户观察（如有）<textarea name="marketEvidence" maxlength="12000"></textarea></label><label>技术实测（如有）<textarea name="evidence" maxlength="12000"></textarea></label>'
          : "") +
        '<button class="btn primary">交回原项目</button></form>',
    );
  }
}
async function botSubmit(type, form, fd) {
  const fields = Object.fromEntries(fd);
  if (type === "bot-repository") {
    await api("repositories", JSON.parse(form.dataset.recipe));
    modal.close();
    await refresh();
    return;
  }
  if (type === "bot-goal") {
    if (!fd.has("manual")) fd.delete("members");
    else fd.set("staffing", "manual");
    fd.set("purpose", fd.has("trial") ? "trial" : "product");
    const v = await api("missions", fd);
    modal.close();
    location.hash = "mission/" + v.id;
  } else if (type === "bot-answer") {
    await api("missions/" + form.dataset.mission + "/answer", {
      ...fields,
      kind: form.dataset.kind,
      ticket: form.dataset.ticket,
    });
    modal.close();
    await refresh();
  } else {
    const id = form.dataset.id;
    await api(id ? "bots/" + id + "/configure" : "bots", {
      ...fields,
      grants: fd.getAll("grants"),
    });
    modal.close();
    await refresh();
  }
}
function bindingFields() {
  const bots = (D.bots || []).filter((b) => b.enabled);
  if (!bots.length) return "";
  const req = {
    ops: ["lead"],
    ios: ["write", "review"],
    platform: ["write", "review"],
    qa: ["verify"],
    cto: ["review", "approve"],
  };
  return (
    '<details><summary>为本项目选择 Bot</summary><p class="hint">留空使用 iOS 工作流的原岗位。每个 Bot 只能占一个岗位。</p>' +
    Object.keys(D.roster)
      .map(
        (lane) =>
          "<label>" +
          esc(role(lane)) +
          '<select data-lane="' +
          esc(lane) +
          '"><option value="">使用原岗位</option>' +
          bots
            .filter((b) =>
              (req[lane] || ["write"]).every((v) => b.grants.includes(v)),
            )
            .map(
              (b) =>
                '<option value="' +
                esc(b.id) +
                '">' +
                esc(b.name) +
                "</option>",
            )
            .join("") +
          "</select></label>",
      )
      .join("") +
    "</details>"
  );
}
