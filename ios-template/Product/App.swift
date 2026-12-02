import SwiftUI

@main
struct EveProduct: App {
    init() {
        #if targetEnvironment(simulator)
        if CommandLine.arguments.contains("-eve-reset"), let id = Bundle.main.bundleIdentifier {
            UserDefaults.standard.removePersistentDomain(forName: id)
        }
        #endif
    }
    var body: some Scene {
        WindowGroup {
            #if DEBUG && targetEnvironment(simulator)
            if CommandLine.arguments.contains("-eve-deny-shortcuts") {
                ProductView().environment(\.openURL, OpenURLAction { url in
                    url.scheme?.lowercased() == "shortcuts" ? .discarded : .systemAction
                })
            } else { ProductView() }
            #else
            ProductView()
            #endif
        }
    }
}
