import AppKit
import KeyboardShortcuts
import SwiftUI

extension KeyChord {
    /// As Mac menus write it, the same as chordLabel in keys.ts.
    var label: String {
        let names = ["Enter": "↩", "Backspace": "⌫", "Escape": "Esc", "Tab": "Tab", " ": "Space", "ArrowUp": "↑", "ArrowDown": "↓", "ArrowLeft": "←", "ArrowRight": "→"]
        let written: [(KeyMod, String)] = [(.ctrl, "⌃"), (.alt, "⌥"), (.shift, "⇧"), (.cmd, "⌘")]
        let held = written.filter { mods.contains($0.0) }.map(\.1).joined()
        return (mods.contains(.fn) ? "fn " : "") + held + (names[key] ?? key.uppercased())
    }
}

/// What one key press means while a shortcut is being recorded.
enum ChordCapture: Equatable {
    case chord(KeyChord)
    case cancel
    case clear
    case ignore
}

enum ChordRecorder {
    private static let named: [UInt16: String] = [36: "Enter", 51: "Backspace", 53: "Escape", 48: "Tab", 49: " ", 123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp"]

    /// The key under the Shift, or a named key such as Enter, as a chord writes it.
    static func key(of event: NSEvent) -> String? {
        guard let key = named[event.keyCode] ?? event.characters(byApplyingModifiers: [])?.lowercased(), !key.isEmpty else { return nil }
        return key
    }

    /// Esc cancels and Delete alone clears. Anything else needs ⌘, ⌃ or ⌥ to be a shortcut, since a
    /// plain key types. The key is the one under the Shift, which is what the keymap and the menu match.
    static func capture(_ event: NSEvent) -> ChordCapture {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
        if flags.isEmpty, event.keyCode == 53 { return .cancel }
        if flags.isEmpty, event.keyCode == 51 { return .clear }
        guard !flags.isDisjoint(with: [.command, .control, .option]) else { return .ignore }
        guard let key = key(of: event) else { return .ignore }
        let mods: [(NSEvent.ModifierFlags, KeyMod)] = [(.control, .ctrl), (.option, .alt), (.shift, .shift), (.command, .cmd)]
        return .chord(KeyChord(key: key, mods: mods.filter { flags.contains($0.0) }.map(\.1)))
    }
}

/// One recording. It takes keys only from `window`, since other Margin windows keep working, and
/// `finish` gets what changed, or nil for no change.
@MainActor final class ChordSession {
    private let window: NSWindow?
    private let finish: (KeyBindingsFile.Change?) -> Void

    init(window: NSWindow?, finish: @escaping (KeyBindingsFile.Change?) -> Void) {
        self.window = window
        self.finish = finish
    }

    func key(_ event: NSEvent) -> NSEvent? {
        guard event.window === window else { return event }
        switch ChordRecorder.capture(event) {
        case .chord(let chord): finish(.keys([chord]))
        case .clear: finish(.unbind)
        case .cancel: finish(nil)
        case .ignore: break
        }
        return nil
    }

    /// A click anywhere ends the recording and still lands.
    func click(_ event: NSEvent) -> NSEvent? {
        finish(nil)
        return event
    }
}

/// A command's keys. A click records the next chord, and Esc or a click elsewhere leaves it as it was.
struct ChordField: View {
    let command: ResolvedCommand
    let change: (KeyBindingsFile.Change) -> Void
    @State private var monitors: [Any] = []

    private var recording: Bool { !monitors.isEmpty }
    private var edited: Bool { command.keys != command.defaultKeys }

    var body: some View {
        HStack(spacing: 6) {
            if edited {
                Button("Reset") { change(.reset) }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                    .font(.system(size: 11))
                    .accessibilityLabel("Reset \(command.title)")
                    .accessibilityIdentifier("Reset-\(command.id)")
            }
            Button(action: start) {
                Text(recording ? "Type a shortcut" : command.keys.isEmpty ? "None" : command.keys.map(\.label).joined(separator: " "))
                    .foregroundStyle(recording || command.keys.isEmpty ? .secondary : .primary)
                    .font(.system(size: 12))
                    .frame(minWidth: 96)
            }
            .accessibilityLabel("\(command.title) shortcut")
            .accessibilityIdentifier("Shortcut-\(command.id)")
        }
        .onDisappear(perform: stop)
    }

    private func start() {
        stop()
        let session = ChordSession(window: NSApp.keyWindow) { result in
            stop()
            if let result { change(result) }
        }
        monitors = [
            NSEvent.addLocalMonitorForEvents(matching: .keyDown) { session.key($0) },
            NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { session.click($0) },
        ].compactMap(\.self)
    }

    private func stop() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
    }
}

/// The Shortcuts tab of Settings: every command that can change, with its keys, and what is wrong.
struct ShortcutsPane: View {
    let model: SettingsModel
    @State private var filter = ""

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                TextField("Filter", text: $filter)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("ShortcutsFilter")
                Button("Reset All") { model.resetShortcuts() }
                    .accessibilityIdentifier("ResetShortcuts")
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)
            // The list scrolls under this edge. Flush against the field, a cut row read as drawn
            // under it (M13.F5).
            .padding(.bottom, 10)
            Divider()
            Form {
                if !workspaces.isEmpty {
                    Section {
                        ForEach(workspaces, id: \.path) { row in
                            LabeledContent {
                                KeyboardShortcuts.Recorder(shortcut: Binding(get: { row.hotkey }, set: { model.setWorkspaceHotkey($0, for: row.path) }))
                                    .accessibilityLabel("Open \(row.name)")
                                    .accessibilityIdentifier("WorkspaceHotkey-\(row.name)")
                            } label: {
                                // Two folders may share a name, so each row shows its path.
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(row.name)
                                    Text(model.workspaceDetail(row))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                }
                            }
                        }
                        if let problem = model.workspaceHotkeyProblem {
                            Label(problem, systemImage: "exclamationmark.triangle")
                                .foregroundStyle(.primary)
                                .accessibilityIdentifier("WorkspaceHotkeyProblem")
                        }
                    } header: {
                        Text("Workspaces")
                    } footer: {
                        Text("Each works from any app, and brings Margin's window to the front in that workspace.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                if !warnings.isEmpty {
                    Section {
                        ForEach(warnings, id: \.self) { warning in
                            Label(warning, systemImage: "exclamationmark.triangle")
                                .foregroundStyle(.primary)
                                .accessibilityIdentifier("ShortcutsProblem")
                        }
                    }
                }
                ForEach(model.shortcutGroups(matching: filter), id: \.name) { group in
                    Section(group.name) {
                        ForEach(group.commands, id: \.id) { command in
                            LabeledContent(command.title) {
                                ChordField(command: command) { model.changeShortcut(command.id, $0) }
                            }
                        }
                    }
                }
            }
            .formStyle(.grouped)
        }
        .frame(height: 560)
    }

    /// The workspaces whose names hold the filter's text.
    private var workspaces: [WorkspaceRow] {
        let words = filter.trimmingCharacters(in: .whitespaces)
        return words.isEmpty ? model.workspaces : model.workspaces.filter { $0.name.localizedCaseInsensitiveContains(words) }
    }

    private var warnings: [String] {
        (model.shortcutsProblem.map { [$0] } ?? []) + model.shortcutWarnings
    }
}
