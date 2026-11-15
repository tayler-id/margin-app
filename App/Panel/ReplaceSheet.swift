import AppKit

/// The sheet that replaces text across the folder (M24.20). It counts the matches and shows each
/// changed line as the fields change, before anything is written, as Rename Tag's sheet counts first.
@MainActor enum ReplaceSheet {
    struct Text: Equatable {
        let title: String
        let find: String
        let replace: String
        let pattern: String
        let action: String
    }

    static let text = Text(title: "Replace in Notes", find: "Find", replace: "Replace with", pattern: "Regular expression", action: "Replace")

    /// Changed lines the preview shows before it says how many more.
    static let shownLines = 100

    static func countLine(_ preview: ReplacePreview, find: String) -> String {
        if find.isEmpty { return "Type the text to find." }
        if let problem = preview.problem { return problem.words }
        if preview.notes.isEmpty { return "No note holds “\(find)”." }
        let matches = preview.matches
        let notes = preview.notes.count
        return "\(matches) \(matches == 1 ? "match" : "matches") in \(notes) \(notes == 1 ? "note" : "notes")."
    }

    /// Each note's title and count, then its changed lines: the text found struck through and the
    /// replacement after it in semibold. Weight and the line carry the change, not color.
    static func previewText(_ preview: ReplacePreview) -> NSAttributedString {
        let regular = NSFont.systemFont(ofSize: 12)
        let semibold = NSFont.systemFont(ofSize: 12, weight: .semibold)
        let out = NSMutableAttributedString()
        func add(_ string: String, _ font: NSFont, _ color: NSColor, struck: Bool = false) {
            var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
            if struck { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            out.append(NSAttributedString(string: string, attributes: attributes))
        }
        let total = preview.notes.reduce(0) { $0 + $1.lines.count }
        var shown = 0
        notes: for note in preview.notes {
            guard shown < shownLines else { break }
            add(note.title, semibold, .labelColor)
            add(" \(note.count)\n", regular, .secondaryLabelColor)
            for line in note.lines {
                guard shown < shownLines else { break notes }
                for piece in line {
                    switch piece {
                    case .kept(let string): add(string, regular, .secondaryLabelColor)
                    case .removed(let string): add(string, regular, .secondaryLabelColor, struck: true)
                    case .added(let string): add(string, semibold, .labelColor)
                    }
                }
                add("\n", regular, .secondaryLabelColor)
                shown += 1
            }
        }
        if total > shown { add("and \(total - shown) more \(total - shown == 1 ? "line" : "lines")\n", regular, .secondaryLabelColor) }
        return out
    }

    /// Shows the sheet on `window` and answers with the change, or nil for Cancel. The count and the
    /// preview follow the fields as they change, from `preview`, and a newer edit cancels an older read.
    static func ask(over window: NSWindow, preview: @escaping @MainActor (String, String, Bool) async -> ReplacePreview) async -> AppModel.BulkChange? {
        let alert = NSAlert()
        alert.messageText = text.title
        alert.addButton(withTitle: text.action)
        alert.addButton(withTitle: "Cancel")
        let find = NSTextField(string: "")
        find.placeholderString = text.find
        find.setAccessibilityLabel(text.find)
        let replace = NSTextField(string: "")
        replace.placeholderString = text.replace
        replace.setAccessibilityLabel(text.replace)
        let pattern = NSButton(checkboxWithTitle: text.pattern, target: nil, action: nil)
        let counted = NSTextField(labelWithString: countLine(ReplacePreview(notes: []), find: ""))
        counted.textColor = .secondaryLabelColor
        counted.setAccessibilityIdentifier("ReplaceCount")
        let lines = NSTextView(frame: NSRect(x: 0, y: 0, width: 360, height: 180))
        lines.isEditable = false
        lines.drawsBackground = false
        lines.textContainerInset = NSSize(width: 4, height: 4)
        lines.setAccessibilityIdentifier("ReplacePreview")
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 360, height: 180))
        scroll.documentView = lines
        scroll.hasVerticalScroller = true
        scroll.borderType = .lineBorder
        scroll.drawsBackground = false
        let stack = NSStackView(views: [find, replace, pattern, counted, scroll])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 8
        stack.frame = NSRect(x: 0, y: 0, width: 360, height: 22 + 22 + 18 + 16 + 180 + 4 * 8)
        for view in [find, replace, scroll] as [NSView] { view.widthAnchor.constraint(equalToConstant: 360).isActive = true }
        scroll.heightAnchor.constraint(equalToConstant: 180).isActive = true
        alert.accessoryView = stack
        var reading: Task<Void, Never>?
        let watcher = FieldWatcher {
            let typed = (find.stringValue, replace.stringValue, pattern.state == .on)
            reading?.cancel()
            reading = Task { @MainActor in
                let found = typed.0.isEmpty ? ReplacePreview(notes: []) : await preview(typed.0, typed.1, typed.2)
                guard !Task.isCancelled, typed == (find.stringValue, replace.stringValue, pattern.state == .on) else { return }
                counted.stringValue = countLine(found, find: typed.0)
                lines.textStorage?.setAttributedString(previewText(found))
            }
        }
        find.delegate = watcher
        replace.delegate = watcher
        pattern.target = watcher
        pattern.action = #selector(FieldWatcher.toggled(_:))
        alert.window.initialFirstResponder = find
        let answer = await withCheckedContinuation { done in
            alert.beginSheetModal(for: window) { done.resume(returning: $0) }
        }
        reading?.cancel()
        withExtendedLifetime(watcher) {}
        guard answer == .alertFirstButtonReturn else { return nil }
        return .replaceText(find: find.stringValue, with: replace.stringValue, pattern: pattern.state == .on)
    }
}
