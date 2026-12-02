import Foundation
import SwiftUI

@main struct HandoffProbe {
    @MainActor static func main() async {
        let suite = "EVEProbe." + UUID().uuidString
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let m = ProductModel(defaults: defaults)
        var captured: [URL] = []
        let accepted = OpenURLAction { url in captured.append(url); return .handled }
        let denied = OpenURLAction { url in captured.append(url); return .discarded }
        for (intent, name) in [(ProductIntent.video, "FamilyVideo"), (.voice, "FamilyVoice"), (.feed, "FamilyFeed"), (.video, "给家人 & 朋友")] {
            precondition(m.saveShortcutName(name, for: intent))
            let count = captured.count
            m.launch(intent, using: accepted)
            precondition(captured.count == count + 1)
            let parts = URLComponents(url: captured.last!, resolvingAgainstBaseURL: false)!
            precondition(parts.scheme == "shortcuts" && parts.host == "run-shortcut" && parts.path.isEmpty)
            precondition(parts.queryItems == [URLQueryItem(name: "name", value: name)])
            await Task.yield()
            precondition(m.failureMessage == nil && m.recentIntent == intent)
            print("PASS captured name=\(name); no external execution")
        }
        precondition(m.saveShortcutName("",for:.voice))
        m.launch(.voice,using:denied)
        for _ in 0..<10 {await Task.yield()}
        precondition(m.failureMessage == "未能打开微信" && captured.last?.absoluteString == "weixin://")
        print("PASS empty binding: root URL, explicit rejection")
        m.launch(.voice,using:denied);m.launch(.feed,using:accepted)
        for _ in 0..<10 {await Task.yield()}
        precondition(m.recentIntent == .feed && m.failureMessage == nil)
        print("PASS previous denial cannot overwrite new accepted request; no success claim")
    }
}
