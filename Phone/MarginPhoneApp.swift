import SwiftUI

/// M37: Margin on an iPhone, sharing the Mac's note store, index and front matter (D53).
@main
struct MarginPhoneApp: App {
    /// The editor page loads at launch and stays, since a cold load takes a noticeable moment.
    @State private var editor: PhoneEditor
    @State private var model: PhoneModel
    @State private var ai: PhoneAI

    init() {
        PhoneEditor.prepare(.standard)
        let editor = PhoneEditor(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL)
        let model = PhoneModel(access: FolderAccess(defaults: .standard))
        _editor = State(initialValue: editor)
        _model = State(initialValue: model)
        _ai = State(initialValue: PhoneAI(editor: editor, model: model, settings: editor.settings))
    }

    var body: some Scene {
        WindowGroup {
            ContentView(model: model, editor: editor, ai: ai)
        }
    }
}
