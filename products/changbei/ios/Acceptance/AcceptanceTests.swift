import XCTest
final class AcceptanceTests: XCTestCase {
  @MainActor func testCase1() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.action.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.video").label, "拨打视频")
    XCTAssertFalse(el("home.nextStep.video").exists)
    el("home.action.video").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    XCTAssertTrue(el("home.nextStep.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.video").label, "拨打视频 · 下一步：聊天→加号→视频通话")
    app.terminate(); app.launchArguments = ["-eve-deny-shortcuts"]; app.launch()
    XCTAssertFalse(el("home.handoffError").exists)
    XCTAssertTrue(el("home.nextStep.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.video").label, "拨打视频 · 下一步：聊天→加号→视频通话")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-1"; shot.lifetime = .keepAlways; add(shot)
  }
  @MainActor func testCase2() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.action.voice").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.voice").label, "发送语音")
    XCTAssertFalse(el("home.nextStep.voice").exists)
    el("home.action.voice").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    XCTAssertTrue(el("home.nextStep.voice").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.voice").label, "发送语音 · 下一步：聊天→语音键→按住说话")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-2"; shot.lifetime = .keepAlways; add(shot)
  }
  @MainActor func testCase3() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.action.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.feed").label, "看朋友圈")
    XCTAssertFalse(el("home.nextStep.feed").exists)
    el("home.action.feed").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-3"; shot.lifetime = .keepAlways; add(shot)
  }
  @MainActor func testCase4() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.familySettings").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.familySettings").label, "家人设置")
    el("home.familySettings").tap()
    replaceText(el("settings.video.name"), "FamilyVideo")
    el("settings.video.save").tap()
    XCTAssertTrue(el("settings.video.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.feedback").label, "已保存名称")
    replaceText(el("settings.voice.name"), "FamilyVoice")
    el("settings.voice.save").tap()
    XCTAssertTrue(el("settings.voice.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.voice.feedback").label, "已保存名称")
    replaceText(el("settings.feed.name"), "FamilyFeed")
    el("settings.feed.save").tap()
    XCTAssertTrue(el("settings.feed.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.feedback").label, "已保存名称")
    replaceText(el("settings.video.name"), "https://example.invalid")
    el("settings.video.save").tap()
    XCTAssertTrue(el("settings.video.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.feedback").label, "请填写名称，不要粘贴网址")
    app.terminate(); app.launchArguments = ["-eve-deny-shortcuts"]; app.launch()
    el("home.familySettings").tap()
    XCTAssertTrue(el("settings.video.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.name").value as? String, "FamilyVideo")
    XCTAssertTrue(el("settings.voice.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.voice.name").value as? String, "FamilyVoice")
    XCTAssertTrue(el("settings.feed.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.name").value as? String, "FamilyFeed")
    el("settings.backHome").tap()
    el("home.action.video").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开快捷指令")
    XCTAssertTrue(el("home.nextStep.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.video").label, "拨打视频 · 下一步：聊天→加号→视频通话")
    el("home.familySettings").tap()
    el("settings.video.clear").tap()
    XCTAssertTrue(el("settings.video.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.feedback").label, "此项将打开微信")
    XCTAssertTrue(el("settings.voice.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.voice.name").value as? String, "FamilyVoice")
    XCTAssertTrue(el("settings.feed.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.name").value as? String, "FamilyFeed")
    el("settings.backHome").tap()
    el("home.action.video").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    el("home.action.voice").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开快捷指令")
    XCTAssertTrue(el("home.nextStep.voice").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.voice").label, "发送语音 · 下一步：聊天→语音键→按住说话")
    el("home.familySettings").tap()
    replaceText(el("settings.voice.name"), "")
    el("settings.voice.save").tap()
    XCTAssertTrue(el("settings.voice.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.voice.feedback").label, "此项将打开微信")
    XCTAssertTrue(el("settings.feed.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.name").value as? String, "FamilyFeed")
    el("settings.backHome").tap()
    el("home.action.voice").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    el("home.action.feed").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开快捷指令")
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    el("home.familySettings").tap()
    el("settings.feed.clear").tap()
    XCTAssertTrue(el("settings.feed.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.feedback").label, "此项将打开微信")
    app.terminate(); app.launchArguments = ["-eve-deny-shortcuts"]; app.launch()
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    el("home.familySettings").tap()
    XCTAssertTrue(el("settings.video.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.name").value as? String, "")
    XCTAssertTrue(el("settings.voice.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.voice.name").value as? String, "")
    XCTAssertTrue(el("settings.feed.name").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.feed.name").value as? String, "")
    el("settings.backHome").tap()
    el("home.action.feed").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-4"; shot.lifetime = .keepAlways; add(shot)
  }
  @MainActor func testCase5() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.action.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.video").label, "拨打视频")
    XCTAssertTrue(el("home.action.voice").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.voice").label, "发送语音")
    XCTAssertTrue(el("home.action.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.feed").label, "看朋友圈")
    el("home.action.feed").tap()
    XCTAssertTrue(el("home.handoffError").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.handoffError").label, "未能打开微信")
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    el("home.familySettings").tap()
    replaceText(el("settings.video.name"), "FamilyVideo")
    el("settings.video.save").tap()
    XCTAssertTrue(el("settings.video.feedback").waitForExistence(timeout: 5)); XCTAssertEqual(el("settings.video.feedback").label, "已保存名称")
    el("settings.backHome").tap()
    XCTAssertTrue(el("home.familySettings").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.familySettings").label, "家人设置")
    app.terminate(); app.launchArguments = ["-eve-deny-shortcuts"]; app.launch()
    XCTAssertTrue(el("home.nextStep.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.nextStep.feed").label, "看朋友圈 · 下一步：发现→朋友圈")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-5"; shot.lifetime = .keepAlways; add(shot)
  }
  @MainActor func testCase6() {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-eve-reset", "-eve-deny-shortcuts"]; app.launch()
    func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    func replaceText(_ field: XCUIElement, _ text: String) { field.tap(); if let previous = field.value as? String, previous != field.placeholderValue, !previous.isEmpty { field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: previous.count)) }; if !text.isEmpty { field.typeText(text) } }
    XCTAssertTrue(el("home.action.video").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.video").label, "拨打视频")
    XCTAssertTrue(el("home.action.voice").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.voice").label, "发送语音")
    XCTAssertTrue(el("home.action.feed").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.action.feed").label, "看朋友圈")
    XCTAssertTrue(el("home.familySettings").waitForExistence(timeout: 5)); XCTAssertEqual(el("home.familySettings").label, "家人设置")
    let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "case-6"; shot.lifetime = .keepAlways; add(shot)
  }
}
