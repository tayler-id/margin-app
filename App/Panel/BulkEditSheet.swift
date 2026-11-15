import AppKit

/// The sheet that renames a tag or property, or sets a property on the listed notes, across the
/// folder (M28.9). It counts the notes as the fields change, before anything is written, as M3.6's
/// link offer counts the links first.
@MainActor enum BulkEditSheet {
    enum Kind { case renameTag, renameProperty, setProperty }

    struct Text: Equatable {
        let title: String
        let first: String
        let second: String
        let action: String
    }

    static func text(_ kind: Kind) -> Text {
        switch kind {
        case .renameTag: Text(title: "Rename Tag", first: "Tag", second: "New name", action: "Rename")
        case .renameProperty: Text(title: "Rename Property", first: "Property", second: "New name", action: "Rename")
        case .setProperty: Text(title: "Set Property on Listed Notes", first: "Property", second: "Value", action: "Set")
        }
    }

    private static func tagName(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        return trimmed.hasPrefix("#") ? String(trimmed.dropFirst()) : trimmed
    }

    static func change(_ kind: Kind, first: String, second: String, listed: [NoteID]) -> AppModel.BulkChange {
        switch kind {
        case .renameTag: .renameTag(from: tagName(first), to: tagName(second))
        case .renameProperty: .renameProperty(from: first.trimmingCharacters(in: .whitespaces), to: second.trimmingCharacters(in: .whitespaces))
        case .setProperty: .setProperty(key: first.trimmingCharacters(in: .whitespaces), value: typed(second), notes: listed)
        }
    }

    /// What a typed value reads as: a number or a day by its shape, and otherwise text, as the
    /// Properties sheet on the page reads one.
    static func typed(_ text: String) -> PropertyValue {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.wholeMatch(of: /-?\d+(\.\d+)?/) != nil, let number = Double(trimmed) { return .number(number) }
        if trimmed.wholeMatch(of: /\d{4}-\d{2}-\d{2}/) != nil { return .date(trimmed) }
        return .text(text)
    }

    private static func notes(_ count: Int) -> String { count == 1 ? "1 note" : "\(count) notes" }

    static func countLine(_ change: AppModel.BulkChange, count: Int) -> String {
        switch change {
        case .renameTag(let from, _):
            if from.isEmpty { return "Name the tag to rename." }
            return count == 0 ? "No note has #\(from)." : "\(notes(count)) \(count == 1 ? "has" : "have") #\(from)."
        case .renameProperty(let from, _):
            if from.isEmpty { return "Name the property to rename." }
            return count == 0 ? "No note has \(from)." : "\(notes(count)) \(count == 1 ? "has" : "have") \(from)."
        case .setProperty(let key, _, let listed):
            return listed.isEmpty ? "The list shows no notes to set." : "Sets \(key) in the \(count) listed \(count == 1 ? "note" : "notes")."
        case .replaceText:
            // Replace in Notes counts matches in a sheet of its own.
            return ""
        }
    }

    static func doneLine(_ change: AppModel.BulkChange, _ result: AcrossResult) -> String {
        var line: String
        if result.applied.isEmpty {
            line = "No note changed."
        } else {
            switch change {
            case .renameTag(let from, let to): line = "Renamed #\(from) to #\(to) in \(notes(result.applied.count))."
            case .renameProperty(let from, let to): line = "Renamed \(from) to \(to) in \(notes(result.applied.count))."
            case .setProperty(let key, _, _): line = "Set \(key) in \(notes(result.applied.count))."
            case .replaceText(let find, _, _): line = "Replaced “\(find)” in \(notes(result.applied.count))."
            }
        }
        if result.held.count == 1, let only = result.held.first {
            line += " " + only.reason
        } else if result.held.count > 1 {
            line += " Margin left \(notes(result.held.count)) alone."
        }
        return line
    }

    /// Shows the sheet on `window` and answers with the change, or nil for Cancel. The count line
    /// follows the fields as they change, from `count`.
    static func ask(_ kind: Kind, listed: [NoteID], over window: NSWindow, count: @escaping @MainActor (AppModel.BulkChange) async -> Int) async -> AppModel.BulkChange? {
        let words = text(kind)
        let alert = NSAlert()
        alert.messageText = words.title
        alert.addButton(withTitle: words.action)
        alert.addButton(withTitle: "Cancel")
        let first = NSTextField(string: "")
        first.placeholderString = words.first
        first.setAccessibilityLabel(words.first)
        let second = NSTextField(string: "")
        second.placeholderString = words.second
        second.setAccessibilityLabel(words.second)
        let counted = NSTextField(labelWithString: countLine(change(kind, first: "", second: "", listed: listed), count: listed.count))
        counted.textColor = .secondaryLabelColor
        counted.setAccessibilityIdentifier("BulkEditCount")
        let stack = NSStackView(views: [first, second, counted])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 8
        stack.frame = NSRect(x: 0, y: 0, width: 280, height: 76)
        for field in [first, second] { field.widthAnchor.constraint(equalToConstant: 280).isActive = true }
        alert.accessoryView = stack
        let recount = FieldWatcher {
            let next = change(kind, first: first.stringValue, second: second.stringValue, listed: listed)
            Task { @MainActor in
                let found = await count(next)
                // Only the fields as they stand now, as an earlier count can land after a later one.
                guard next == change(kind, first: first.stringValue, second: second.stringValue, listed: listed) else { return }
                counted.stringValue = countLine(next, count: found)
            }
        }
        first.delegate = recount
        second.delegate = recount
        alert.window.initialFirstResponder = first
        let answer = await withCheckedContinuation { done in
            alert.beginSheetModal(for: window) { done.resume(returning: $0) }
        }
        withExtendedLifetime(recount) {}
        guard answer == .alertFirstButtonReturn else { return nil }
        return change(kind, first: first.stringValue, second: second.stringValue, listed: listed)
    }
}

/// Calls back on each edit of the fields it is the delegate of.
final class FieldWatcher: NSObject, NSTextFieldDelegate {
    private let changed: @MainActor () -> Void

    init(_ changed: @escaping @MainActor () -> Void) {
        self.changed = changed
    }

    func controlTextDidChange(_ notification: Notification) {
        MainActor.assumeIsolated { changed() }
    }

    /// A checkbox beside the fields changes what they mean, so it counts as an edit (M24.201).
    @MainActor @objc func toggled(_ sender: Any?) {
        changed()
    }
}
