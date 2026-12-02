# 把一个目标交给 EVE

接手已有仓库可走 [Bot 的原地交付入口](bot-runtime.md#一次登记一个已有项目)：在原目录实际验收。该入口与下述新建 iOS 工程工作流独立；已实测[命令行产品](verification/repository/README.md)及[已存在的 iPhone App](verification/existing-ios/README.md)。原 App 有两套独立证据：同版用户路径的 XCUITest 回执，以及 PM、设计师看过实际截图后分别作出的判断。均未改动商业 Copilot。

[Bot 团队](bot-runtime.md) 是默认入口，一个 Bot 可独立工作，同一程序可启动多个身份。项目不预设人数：实测中，[实验初稿](verification/goal-intake/experiment-draft.json)由负责人一人交付，[命令行项目](verification/repository/desk-intake.json)由四人实现和验证，[已有 iOS 项目](verification/existing-ios/path-intake.json)由六人交付。iOS 的人数约束来自需要作者以外的同事分别评审代码、验收行为、走查功能和界面。以下是**新建 iOS 产品的专用工作流**。

工作台「新建项目 → 交给团队执行」把目标、目标宿主和是否自动派单写进同一份项目状态。COO 接单；PM 拆用户结果，CTO 和 QA 分别审可行性，增长岗核实需求。工程中遇到原方案不可行，工程师找同事，PM、设计和 QA 讨论，CTO 裁决；改变产品承诺要 CEO 决定。两位工程师各自交 PR，对方评审，作者收到评论后去读原 PR。模拟器验收、PM 功能走查、设计走查和 CTO 签核仍是不同岗位的责任。

桌面服务只在提交、恢复或可重试的错误发生时唤醒项目。关网页不停工；Mac 关机期间不会执行。重启服务后只接手已委派、没有活锁、仍在开发的目标。同阶段临时连接错误、部分 HTTP 错误或模拟器暂时无法启动测试 runner 时最多尝试三次，等待时间依次为 15 和 30 秒。已知权限或业务错误不会自动重试。到达业务暂停、版本交付或发布阶段后，开发循环停止。不会因重启上传、送审或替 CEO 改范围。终端使用 `npm start -- goal "方向"` 可前台执行；`new` 仍只建档。

项目总览逐个目标对应 QA 用例、PM 场景和截图。在签核、读取结果或使用受测源码时重算证据摘要。源码或截图被替换后，不能沿用旧签核。此专用新建工作流只会创建新 iOS App，在该表单选择现有宿主会停在 CTO 接入点；已接入的本机工程须从 Bot 团队的仓库入口派单；不能交付独立预览来冒充集成。可执行版本、外部实测、Apple 上架和增长是不同结果。上架回执确认后可登记有出处、版本与时间窗口的聚合观察；这是人工提供的观测，不会自动从第三方拉取分析数据，也不能证明因果。

## 两个来源，分别处理

* **贺卡项目是真实宿主的历史案例，不是 EVE 员工的工单。** 来源：OfficeMobile 的本地提交 `637e5719081d9`，`officemobile/ios/features/copilot-christmas-letter/IMPLEMENTATION.md`。预览正常不代表 Copilot 内输入时不会关闭；单次读缓存约 4 毫秒不等于页面渲染时间；系统分享面板出现不等于分享或带来新用户。把这些教训作为岗位基础技能：指定交付宿主、对已批准资源做比对、沿滑动/输入/收键盘/公开预览路径验收，分开记录商业指标。此案例不写入任何员工的个人履历。
* **Lauren Tan（poteto）的方法。** [Peter Yang 访谈 14:16：合并前验证](https://www.youtube.com/watch?v=xZ5TEaleUdg&t=856s)、[25:22：工程 bot 团队](https://www.youtube.com/watch?v=xZ5TEaleUdg&t=1522s)；[GitHub 中文整理](https://github.com/JOYCE9896/frontier-ai-courses/tree/main/Lauren-Tan-Grok-Bot)注明根据字幕转述，非逐字译稿；另有[11 月 YC 访谈 22:35 的工程流程](https://www.youtube.com/watch?v=y1-9yeYLJUo&t=1355s)，以及[72 小时团队直播的中文译介](https://github.com/siyuanfeng636-cpu/grokbot-field-notes-zh)（不同场次）；另见[作者的 pstack](https://github.com/cursor/plugins/tree/main/pstack)。值得借鉴的是让负责人派给有边界的岗位，并让验收可重复执行。EVE 把个人身份与岗位分开；可并行征询同事、按版本复核，iOS 项目保留九岗的发布门槛，没有照搬岗位数、安装第三方插件或引入 Cursor/Codex 运行依赖。

拒收的 QA 测试计划会带着 PM 的具体反例退回一次，由 QA 修改、PM 再验。开发阶段需要 CEO 答复时，工作台可以在原项目回复，保存原轮次，再交回 COO。模拟器回归可运行 `node test/simulator/card-journey.mjs`（需要 Xcode 和 iPhone 模拟器，只验证 harness 的交互测试能力）。

一次文字翻词练习暴露了模板偏见：有插画资产，不意味着每个产品的主屏都必须显示它。现在由设计师在布局中说明是否展示，设计和 PM 根据实际截图判断。只因旧源码名称检查停下、且两份作者回执仍与原候选相同的项目，可以重新检查原候选，恢复到创建 PR 之前，后续走查与批准仍不可跳过。对同版验收中完全相同的截图逐一核对原文件，发给模型时合并重复图片并列出所有对应场景，不丢掉任何检查项。


如果同行已通过、验收方只是缺实测，EVE 把补证分派给 QA；发现实现缺陷仍交回工程师。同一候选最多自动补跑一次：用原先受测的 App、独立测试 runner、同版本临时模拟器，按 PM 场景在两档系统字号下留下有顺序的画面。用例断言失败则返工。只把新证据派给原退回人，保留已经通过的意见，每次复核仍可退回。若剩下必须由人直接观察的行为，工作台「补交同版实测」可提交观察记录，不需要 CEO 改范围或签字代替评审。

自动派单的真实项目若在工程签核或业务停工后的复盘环节断线，服务重启后按已有个人回执恢复，只处理未完成项；明确的无效经验不自动重试。学习和工程各自记录，复盘不会触发重新构建、变更拒收或代替发布授权。最新[三种交付及源码回执](verification/goal-intake/README.md)可独立核对。
