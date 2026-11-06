import AppKit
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

    /// Esc cancels and Delete alone clears. Anything else needs ⌘, ⌃ or ⌥ to be a shortcut, since a
    /// plain key types. The key is the one under the Shift, which is what the keymap and the menu match.
    static func capture(_ event: NSEvent) -> ChordCapture {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
        if flags.isEmpty, event.keyCode == 53 { return .cancel }
        if flags.isEmpty, event.keyCode == 51 { return .clear }
        guard !flags.isDisjoint(with: [.command, .control, .option]) else { return .ignore }
        guard let key = named[event.keyCode] ?? event.characters(byApplyingModifiers: [])?.lowercased(), !key.isEmpty else { return .ignore }
        let mods: [(NSEvent.ModifierFlags, KeyMod)] = [(.control, .ctrl), (.option, .alt), (.shift, .shift), (.command, .cmd)]
        return .chord(KeyChord(key: key, mods: mods.filter { flags.contains($0.0) }.map(\.1)))
    }
}

/// A command's keys. A click records the next chord, and Esc or a click elsewhere leaves it as it was.
struct ChordField: View {
    let command: ResolvedCommand
    let change: (KeyBindingsFile.Change) -> Void
    @State private var monitor: Any?

    private var recording: Bool { monitor != nil }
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
            Button(action: toggle) {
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

    private func toggle() {
        if recording { stop() } else { start() }
    }

    private func start() {
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            switch ChordRecorder.capture(event) {
            case .chord(let chord):
                stop()
                change(.keys([chord]))
            case .clear:
                stop()
                change(.unbind)
            case .cancel:
                stop()
            case .ignore:
                break
            }
            return nil
        }
    }

    private func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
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
            Form {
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

    private var warnings: [String] {
        (model.shortcutsProblem.map { [$0] } ?? []) + model.shortcutWarnings
    }
}
