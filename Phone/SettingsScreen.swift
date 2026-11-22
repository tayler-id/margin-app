import SwiftUI

/// The phone's settings (M37.6): the theme, the text size, the Markdown flavor and hidden marks, kept
/// in the Mac's own `AppSettings` and sent to the page as each one changes.
struct SettingsScreen: View {
    let editor: PhoneEditor
    @Environment(\.dismiss) private var dismiss
    @State private var theme: Theme
    @State private var size: Double
    @State private var flavor: Profile
    @State private var hideMarks: Bool

    /// The flavors in the order the Mac's Settings lists them.
    private static let flavors: [(Profile, String)] = [(.all, "All extensions"), (.commonmark, "CommonMark"), (.github, "GitHub"), (.obsidian, "Obsidian"), (.pandoc, "Pandoc"), (.multimarkdown, "MultiMarkdown")]

    init(editor: PhoneEditor) {
        self.editor = editor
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
