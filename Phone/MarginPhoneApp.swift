import SwiftUI

/// M37: Margin on an iPhone, sharing the Mac's note store, index and front matter (D53).
@main
struct MarginPhoneApp: App {
    @State private var parts: PhoneParts?

    var body: some Scene {
        WindowGroup {
            if let parts {
                ContentView(model: parts.model, editor: parts.editor, ai: parts.ai)
            } else {
                Color.clear.onAppear { parts = PhoneParts() }
            }
        }
    }
}

/// The editor page loads as the first window appears and stays, since a cold load takes a noticeable
/// moment. A web view made in the app's `init`, before iOS had made a window, ended the app at the
/// first tap on the page, in UIKit's touch handling with "object cannot be nil" (M37.F1).
@MainActor
struct PhoneParts {
    let editor: PhoneEditor
    let model: PhoneModel
    let ai: PhoneAI

    init() {
        PhoneEditor.prepare(.standard)
        editor = PhoneEditor(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL)
        model = PhoneModel(access: FolderAccess(defaults: .standard))
        ai = PhoneAI(editor: editor, model: model, settings: editor.settings)
    }
}
