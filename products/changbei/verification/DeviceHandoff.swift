import XCTest

/// Run only in the Acceptance target of a scratch copy of the reviewed source archive.
final class DeviceHandoff: XCTestCase {
    @MainActor func testVideo() throws { try check("video", "拨打视频 · 下一步：聊天→加号→视频通话") }
    @MainActor func testVoice() throws { try check("voice", "发送语音 · 下一步：聊天→语音键→按住说话") }
    @MainActor func testFeed() throws { try check("feed", "看朋友圈 · 下一步：发现→朋友圈") }

    @MainActor private func check(_ key: String, _ guidance: String) throws {
        #if targetEnvironment(simulator)
        throw XCTSkip("Requires physical iPhone and installed WeChat")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        let wechat = XCUIApplication(bundleIdentifier: "com.tencent.xin")
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        app.launch()
        let button = app.buttons["home.action." + key]
        XCTAssertTrue(button.waitForExistence(timeout: 5))
        guard button.value as? String == "先打开微信，再由您操作" else {
            throw XCTSkip("Unknown or bound action; personal shortcuts are not run")
        }
        button.tap()
        if !wechat.wait(for: .runningForeground, timeout: 3) {
            // Only accept the named Open action on a system alert mentioning WeChat.
            let alert = system.alerts.firstMatch
            let wechatText = NSPredicate(format: "label CONTAINS %@ OR label CONTAINS[c] %@", "微信", "WeChat")
            if alert.exists && (wechatText.evaluate(with: alert) || alert.staticTexts.containing(wechatText).count > 0) {
                for title in ["打开", "打開", "開啟", "Open"] where alert.buttons[title].exists {
                    alert.buttons[title].tap()
                    break
                }
            }
        }
        let reached = wechat.wait(for: .runningForeground, timeout: 6)
        var observed = "unclassified"
        if reached {
            // Only check known interface labels; do not enumerate or interact with conversations.
            if ["朋友圈", "Moments"].contains(where: { wechat.navigationBars[$0].exists }) {
                observed = "moments-title-visible"
            } else if ["通讯录", "Contacts"].contains(where: { wechat.tabBars.buttons[$0].exists }) {
                observed = "main-tabs-present"
            }
        }
        app.activate()
        let tip = app.descendants(matching: .any).matching(identifier: "home.nextStep." + key).firstMatch
        let restored = tip.waitForExistence(timeout: 5) && tip.label == guidance
        print("EVE_DEVICE button=\(key) wechatForeground=\(reached) observed=\(observed) returnGuidance=\(restored)")
        XCTAssertTrue(reached, "WeChat did not reach the foreground")
        XCTAssertTrue(restored, "The expected instruction was not shown on return")
        #endif
    }
}
