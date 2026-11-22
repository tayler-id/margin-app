import SwiftUI

/// The phone's settings (M37.6): the theme, the text size, the Markdown flavor and hidden marks, kept
/// in the Mac's own `AppSettings` and sent to the page as each one changes.
struct SettingsScreen: View {
    let editor: PhoneEditor
    let ai: PhoneAI
    @State private var aiOn: Bool
    /// Why the on-device model cannot run here, read when the screen opens.
    @State private var unavailable: String?
    @Environment(\.dismiss) private var dismiss
    @State private var theme: Theme
    @State private var size: Double
    @State private var flavor: Profile
    @State private var hideMarks: Bool

    /// The flavors in the order the Mac's Settings lists them.
    private static let flavors: [(Profile, String)] = [(.all, "All extensions"), (.commonmark, "CommonMark"), (.github, "GitHub"), (.obsidian, "Obsidian"), (.pandoc, "Pandoc"), (.multimarkdown, "MultiMarkdown")]

    init(editor: PhoneEditor, ai: PhoneAI) {
        self.editor = editor
        self.ai = ai
        _aiOn = State(initialValue: ai.isOn)
        _theme = State(initialValue: editor.settings.theme)
        _size = State(initialValue: editor.settings.fontSize)
        _flavor = State(initialValue: editor.settings.defaultProfile)
        _hideMarks = State(initialValue: editor.settings.hideSyntax)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Reading") {
                    Picker("Theme", selection: $theme) {
                        ForEach(Theme.allCases, id: \.self) { Text($0.title).tag($0) }
                    }
                    Stepper("Text size \(Int(size)) pt", value: $size, in: 13...28, step: 1)
                    Toggle("Hide Markdown marks", isOn: $hideMarks)
                }
                Section {
                    Picker("Flavor", selection: $flavor) {
                        ForEach(Self.flavors, id: \.0) { Text($0.1).tag($0.0) }
                    }
                } header: {
                    Text("Markdown")
                } footer: {
                    Text("A note whose front matter names a flavor keeps its own.")
                }
                Section {
                    Toggle("AI on this device", isOn: $aiOn)
                } header: {
                    Text("AI")
                } footer: {
                    Text(unavailable ?? "Apple's on-device model runs each AI command, and nothing leaves the phone. A note or folder your AI rules keep out is never sent.")
                }
            }
            .task { unavailable = await ai.unavailable() }
            .onChange(of: aiOn) { _, value in
                Task {
                    let on = await ai.set(value)
                    if on != value {
                        aiOn = on
                        unavailable = await ai.unavailable()
                    }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .onChange(of: theme) { _, value in send(.theme(value)) }
            .onChange(of: size) { _, value in send(.fontSize(value)) }
            .onChange(of: flavor) { _, value in send(.profile(value)) }
            .onChange(of: hideMarks) { _, value in send(.hideSyntax(value)) }
        }
    }

    private func send(_ setting: AppSettings.EditorSetting) {
        Task { try? await editor.apply(setting) }
    }
}
