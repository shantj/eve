import Foundation
import Observation
import SwiftUI

enum ProductIntent: String, CaseIterable {
    case video, voice, feed
}

@MainActor
@Observable
final class ProductModel {
    private let defaults: UserDefaults
    private static let recentKey = "ProductModel.recentIntent"
    private static let linkDetector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
    private var names: [ProductIntent: String] = [:]
    @ObservationIgnored private var latestRequest: UUID?

    private(set) var recentIntent: ProductIntent?
    private(set) var failureMessage: String?

    var nextStep: String? {
        switch recentIntent {
        case .video: return "聊天→加号→视频通话"
        case .voice: return "聊天→语音键→按住说话"
        case .feed: return "发现→朋友圈"
        case nil: return nil
        }
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        recentIntent = defaults.string(forKey: Self.recentKey).flatMap(ProductIntent.init(rawValue:))
        for intent in ProductIntent.allCases {
            names[intent] = defaults.string(forKey: Self.nameKey(for: intent))
        }
    }

    private static func nameKey(for intent: ProductIntent) -> String {
        "ProductModel.shortcut." + intent.rawValue
    }

    private static func isURLInput(_ value: String) -> Bool {
        if URLComponents(string: value)?.scheme != nil || value.hasPrefix("//") || value.lowercased().hasPrefix("www.") {
            return true
        }
        let range = NSRange(value.startIndex..<value.endIndex, in: value)
        return linkDetector?.firstMatch(in: value, options: [], range: range)?.range == range
    }

    func shortcutName(for intent: ProductIntent) -> String {
        names[intent] ?? ""
    }

    @discardableResult
    func saveShortcutName(_ name: String, for intent: ProductIntent) -> Bool {
        let value = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let key = Self.nameKey(for: intent)
        if value.isEmpty {
            defaults.removeObject(forKey: key)
            names.removeValue(forKey: intent)
        } else {
            guard !Self.isURLInput(value) else { return false }
            defaults.set(value, forKey: key)
            names[intent] = value
        }
        return true
    }

    func launch(_ intent: ProductIntent, using openURL: OpenURLAction) {
        defaults.set(intent.rawValue, forKey: Self.recentKey)
        recentIntent = intent
        failureMessage = nil
        let request = UUID()
        latestRequest = request

        let name = shortcutName(for: intent)
        let url: URL?
        let failure: String
        if name.isEmpty {
            url = URL(string: "weixin://")
            failure = "未能打开微信"
        } else {
            var components = URLComponents()
            components.scheme = "shortcuts"
            components.host = "run-shortcut"
            components.queryItems = [URLQueryItem(name: "name", value: name)]
            url = components.url
            failure = "未能打开快捷指令"
        }

        guard let url else {
            failureMessage = failure
            return
        }
        openURL(url) { [weak self] accepted in
            guard !accepted else { return }
            Task { @MainActor [weak self] in
                guard let self, self.latestRequest == request else { return }
                self.failureMessage = failure
            }
        }
    }
}
