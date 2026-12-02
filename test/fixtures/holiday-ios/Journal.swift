import SwiftUI

// Synthetic offline data, belonging only to this simulator fixture.
@main struct WinterJournal: App {
    var body: some Scene { WindowGroup { Journal() } }
}
struct Journal: View {
    @State private var page = 0
    var body: some View {
        VStack(spacing: 28) {
            if page == 0 {
                Text("Winter Journal").font(.largeTitle).accessibilityIdentifier("homeTitle")
                Button("Open my year") { page = 1 }.accessibilityIdentifier("openYear")
            } else if page == 1 {
                Text("Private journal").font(.title)
                Text("A private question about moving").accessibilityIdentifier("privateQuestion")
                Text("Learn guitar").accessibilityIdentifier("yearGoal")
                Button("Preview postcard") { page = 2 }.accessibilityIdentifier("previewButton")
            } else {
                Text("Happy holidays").font(.title).accessibilityIdentifier("greeting")
                Button("Back to journal") { page = 1 }.accessibilityIdentifier("backButton")
            }
        }.padding()
    }
}
