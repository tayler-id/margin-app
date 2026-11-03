import AppKit
import KeyboardShortcuts
import Observation
import SwiftUI

/// What the Settings window shows and does. Native code fills it and acts on its callbacks.
@MainActor @Observable final class SettingsModel {
    /// The notes folder, nil before the first run picks one.
    var folder: URL?
    /// Why the folder just chosen cannot be used.
    var folderProblem: String?
    @ObservationIgnored var chooseFolder: () -> Void = {}
    /// The panel's global shortcut. Change it through `setHotkey`, which tells native.
    private(set) var hotkey: KeyboardShortcuts.Shortcut?
    @ObservationIgnored var onHotkeyChange: (KeyboardShortcuts.Shortcut?) -> Void = { _ in }

    func setHotkey(_ shortcut: KeyboardShortcuts.Shortcut?) {
        hotkey = shortcut
        onHotkeyChange(shortcut)
    }

    /// Fills the shortcut from settings without telling native.
    func show(hotkey shortcut: KeyboardShortcuts.Shortcut?) {
        hotkey = shortcut
    }

    /// The folder's path with the home folder written as ~.
    var folderPath: String {
        folder.map { ($0.path as NSString).abbreviatingWithTildeInPath } ?? ""
    }
}

struct SettingsView: View {
    let model: SettingsModel

    var body: some View {
        Form {
            Section {
                LabeledContent("Notes folder") {
                    HStack {
                        Text(model.folderPath.isEmpty ? "None chosen" : model.folderPath)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .textSelection(.enabled)
                            .accessibilityIdentifier("NotesFolderPath")
                        Button("Choose…") { model.chooseFolder() }
                            .accessibilityIdentifier("ChooseNotesFolder")
                    }
                }
                if let problem = model.folderProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("FolderProblem")
                }
            }
            Section {
                LabeledContent("Show or hide Margin") {
                    KeyboardShortcuts.Recorder(shortcut: Binding(get: { model.hotkey }, set: { model.setHotkey($0) }))
                        .accessibilityIdentifier("HotkeyRecorder")
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 480)
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// The Settings window, opened with ⌘, and kept for the life of the app.
@MainActor final class SettingsWindow {
    let model: SettingsModel
    private(set) lazy var window: NSWindow = {
        let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(model: model)))
        window.title = "Settings"
        window.identifier = NSUserInterfaceItemIdentifier("Settings")
        window.styleMask = [.titled, .closable]
        window.center()
        return window
    }()

    init(model: SettingsModel) {
        self.model = model
    }

    func show() {
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }
}
