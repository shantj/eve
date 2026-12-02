// ProductView.swift
import SwiftUI
import Accessibility

private func rgb(_ hex: Int) -> Color {
    Color(.sRGB, red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: 1)
}

private extension ProductIntent {
    var uiTitle: String {
        switch self {
        case .video: return "拨打视频"
        case .voice: return "发送语音"
        case .feed: return "看朋友圈"
        }
    }

    var uiSymbol: String {
        switch self {
        case .video: return "video.fill"
        case .voice: return "waveform"
        case .feed: return "photo.on.rectangle"
        }
    }

    var uiColor: Color {
        switch self {
        case .video: return rgb(0x245981)
        case .voice: return rgb(0x14645E)
        case .feed: return rgb(0x87451E)
        }
    }
}

@MainActor
struct ProductView: View {
    private enum HomeSpot: Hashable { case error, guide, settings }
    private struct Reveal: Equatable {
        var spot: HomeSpot?
        var revision = 0
    }
    private struct Handoff: Equatable {
        let attempt: Int
        let failure: String?
    }

    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var model = ProductModel()
    @State private var inSettings = false
    @State private var drafts: [ProductIntent: String] = [:]
    @State private var feedback: [ProductIntent: String] = [:]
    @State private var attempt = 0
    @State private var awaitingReturn = false
    @State private var reveal = Reveal()
    @FocusState private var editing: ProductIntent?
    @AccessibilityFocusState private var homeFocus: HomeSpot?

    private let paper = rgb(0xFFF8EB)
    private let ink = rgb(0x173747)

    init() {}

    var body: some View {
        Group {
            if inSettings { settings } else { home }
        }
        .foregroundStyle(ink)
        .tint(ink)
        .background(paper.ignoresSafeArea())
        .onChange(of: Handoff(attempt: attempt, failure: model.failureMessage)) { _, result in
            guard !inSettings, result.failure != nil else { return }
            awaitingReturn = false
            requestFocus(.error)
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active, awaitingReturn, !inSettings else { return }
            awaitingReturn = false
            requestFocus(model.failureMessage == nil ? .guide : .error)
        }
    }

    private var adaptiveRow: AnyLayout {
        if typeSize.isAccessibilitySize {
            return AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
        }
        return AnyLayout(HStackLayout(alignment: .center, spacing: 12))
    }

    private var home: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    heading("长辈三键")
                    ForEach(ProductIntent.allCases, id: \.self) { intent in
                        entry(intent)
                    }
                    if let intent = model.recentIntent, let step = model.nextStep {
                        guidance(intent, step: step)
                    }
                    secondary("家人设置", action: openSettings)
                        .accessibilityIdentifier("home.familySettings")
                        .accessibilityFocused($homeFocus, equals: .settings)
                        .id(HomeSpot.settings)
                    Image("BrandArtwork")
                        .resizable().scaledToFit()
                        .frame(width: 120, height: 60)
                        .frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                }
                .padding(16)
            }
            .task(id: reveal) { @MainActor in
                guard let spot = reveal.spot else { return }
                await Task.yield()
                guard !Task.isCancelled else { return }
                proxy.scrollTo(spot, anchor: spot == .settings ? .center : .top)
                await Task.yield()
                guard !Task.isCancelled else { return }
                homeFocus = spot
            }
        }
    }

    private func entry(_ intent: ProductIntent) -> some View {
        let detail = model.shortcutName(for: intent).isEmpty ? "先打开微信，再由您操作" : "先运行家人设置的快捷指令"
        return Button {
            requestFocus(nil)
            attempt &+= 1
            awaitingReturn = true
            model.launch(intent, using: openURL)
        } label: {
            adaptiveRow {
                Image(systemName: intent.uiSymbol)
                    .font(.title).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(intent.uiTitle).font(.title.bold())
                    Text(detail).font(.body)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .multilineTextAlignment(.leading)
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .foregroundStyle(.white)
            .background(intent.uiColor, in: RoundedRectangle(cornerRadius: 16))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(intent.uiTitle))
        .accessibilityValue(Text(detail))
        .accessibilityIdentifier("home.action." + intent.rawValue)
    }

    private func guidance(_ intent: ProductIntent, step: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let message = model.failureMessage {
                Text(message)
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("home.handoffError")
                    .accessibilityFocused($homeFocus, equals: .error)
                    .id(HomeSpot.error)
            }
            Text(intent.uiTitle + " · 下一步：" + step)
                .font(.title2.weight(.semibold))
                .accessibilityIdentifier("home.nextStep." + intent.rawValue)
                .accessibilityFocused($homeFocus, equals: .guide)
                .id(HomeSpot.guide)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 16))
    }

    private var settings: some View {
        GeometryReader { viewport in
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        heading("家人设置")
                        secondary("返回首页", action: backHome)
                            .accessibilityIdentifier("settings.backHome")
                        Text("请先在这部 iPhone 的快捷指令中亲自试过，再填写名称。留空保存或清除后，此项将打开微信。")
                            .font(.body).fixedSize(horizontal: false, vertical: true)
                        ForEach(ProductIntent.allCases, id: \.self) { intent in
                            settingsGroup(intent)
                        }
                    }
                    .padding(16)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: editing) { _, intent in
                    if let intent { proxy.scrollTo(fieldAnchor(intent), anchor: .top) }
                }
                .onChange(of: viewport.size.height) { oldHeight, height in
                    if height < oldHeight, let intent = editing {
                        proxy.scrollTo(fieldAnchor(intent), anchor: .top)
                    }
                }
            }
        }
    }

    private func settingsGroup(_ intent: ProductIntent) -> some View {
        let prefix = "settings." + intent.rawValue + "."
        return VStack(alignment: .leading, spacing: 8) {
            Text(intent.uiTitle)
                .font(.title2.bold()).accessibilityAddTraits(.isHeader)
            Text("快捷指令名称")
                .font(.body).accessibilityHidden(true)
            TextField("", text: draft(for: intent))
                .font(.body)
                .textFieldStyle(.plain)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($editing, equals: intent)
                .submitLabel(.done)
                .onSubmit {
                    commit(intent, clear: false)
                    editing = nil
                }
                .padding(.horizontal, 12)
                .frame(maxWidth: .infinity, minHeight: 56)
                .contentShape(Rectangle())
                .onTapGesture { editing = intent }
                .overlay {
                    RoundedRectangle(cornerRadius: 10).strokeBorder(ink)
                        .allowsHitTesting(false).accessibilityHidden(true)
                }
                .accessibilityLabel(Text(intent.uiTitle + "，快捷指令名称"))
                .accessibilityHint("请输入快捷指令名称，而不是网址")
                .accessibilityIdentifier(prefix + "name")
                .id(fieldAnchor(intent))

            // 独立的常驻文本节点：编辑和收起键盘都不重建反馈控件。
            Text(feedback[intent] ?? "留空可恢复打开微信")
                .font(.body.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(prefix + "feedback")

            adaptiveRow {
                secondary("保存") { commit(intent, clear: false) }
                    .accessibilityLabel(Text("保存" + intent.uiTitle + "的名称"))
                    .accessibilityIdentifier(prefix + "save")
                secondary("清除") { commit(intent, clear: true) }
                    .accessibilityLabel(Text("清除" + intent.uiTitle + "的名称"))
                    .accessibilityIdentifier(prefix + "clear")
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 16))
    }

    private func draft(for intent: ProductIntent) -> Binding<String> {
        Binding(get: { drafts[intent] ?? "" }, set: { newValue in
            guard newValue != (drafts[intent] ?? "") else { return }
            drafts[intent] = newValue
            feedback.removeValue(forKey: intent)
        })
    }

    private func commit(_ intent: ProductIntent, clear: Bool) {
        let input = clear ? "" : (drafts[intent] ?? "")
        let message: String
        if model.saveShortcutName(input, for: intent) {
            let stored = model.shortcutName(for: intent)
            drafts[intent] = stored
            message = stored.isEmpty ? "此项将打开微信" : "已保存名称"
        } else {
            message = "请填写名称，不要粘贴网址"
        }
        feedback[intent] = message
        AccessibilityNotification.Announcement(message).post()
    }

    private func openSettings() {
        awaitingReturn = false
        requestFocus(nil)
        for intent in ProductIntent.allCases {
            drafts[intent] = model.shortcutName(for: intent)
        }
        feedback.removeAll()
        inSettings = true
    }

    private func backHome() {
        editing = nil
        inSettings = false
        requestFocus(.settings)
    }

    private func requestFocus(_ spot: HomeSpot?) {
        homeFocus = nil
        reveal = Reveal(spot: spot, revision: reveal.revision &+ 1)
    }

    private func fieldAnchor(_ intent: ProductIntent) -> String { "field." + intent.rawValue }

    private func heading(_ title: String) -> some View {
        Text(title).font(.title.bold()).accessibilityAddTraits(.isHeader)
    }

    private func secondary(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.body.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
                .padding(8)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(.white, in: RoundedRectangle(cornerRadius: 12))
                .overlay {
                    RoundedRectangle(cornerRadius: 12).strokeBorder(ink)
                        .allowsHitTesting(false).accessibilityHidden(true)
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
