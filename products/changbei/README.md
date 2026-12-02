# 长辈三键

**当前结论：这是 EVE 的交付演练。工程签核保留，产品已退回，没有上架。** 视频按钮实测只到聊天列表；语音和朋友圈未实测；没有长辈用户研究数据。见[演练复盘](verification/EVE交付演练.md)。

微信辅助试产项目，使用真实本机 Agent Maestro 岗位工单，项目编号 2026-11-22-ef3fab47。打开[本机项目](http://127.0.0.1:4317/#project/2026-11-22-ef3fab47)查看当前进度、工单、重试与评审；「交付与发布」展示电子签核、受测源码和真机门禁。本目录保留产品资料、已验收的 Xcode 工程和可复跑的模型补测，不包含账号或签名密钥。

- [需求与能力边界](PRD.md)
- [真机测试与发布核对](发布核对.md)
- [待发行方核对的商店文案](商店文案.md)

外部依赖需独立验收：运行一个快捷指令或打开微信，不证明微信已向指定亲友发起了视频通话。未取得相应真机结果时不应以该能力送审或宣传。

已验收工程：[Product.xcodeproj](ios/Product.xcodeproj)。从同版受测源码包原样解包，可直接用 Xcode 选择 iPhone 模拟器运行。模型补测：在本目录执行 swiftc -parse-as-library ios/Product/ProductModel.swift verification/HandoffProbe.swift -o /tmp/eve-handoff-probe，再执行 /tmp/eve-handoff-probe；只检查交给系统的请求，不访问微信。
