import SwiftUI

/// M37: Margin on an iPhone, sharing the Mac's note store, index and front matter (D53).
@main
struct MarginPhoneApp: App {
    /// The editor page loads at launch and stays, since a cold load takes a noticeable moment.
    @State private var editor: PhoneEditor

    init() {
        PhoneEditor.prepare(.standard)
        _editor = State(initialValue: PhoneEditor(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL))
    }

    var body: some Scene {
        WindowGroup {
            ContentView(model: PhoneModel(access: FolderAccess(defaults: .standard)), editor: editor)
        }
    }
}
