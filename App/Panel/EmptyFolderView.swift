import AppKit

/// What the editor column shows for an empty notes folder (SPEC "Panel anatomy", U12): what to do
/// first, then three keys worth knowing. `hotkey` is the panel hotkey as Settings holds it, and its
/// row leaves when the hotkey is off.
final class EmptyFolderView: NSView {
    struct Hint {
        let keys: KeycapView
        let label: NSTextField
    }

    let title = NSTextField(labelWithString: "No notes yet")
    private let before = NSTextField(labelWithString: "Type a title above and press")
    let key = KeycapView(chord: "↩")
    let after = NSTextField(labelWithString: ".")
    private(set) var hints: [Hint] = []

    var instructionText: String { "\(before.stringValue) \(key.keys.joined())\(after.stringValue)" }

    init(hotkey: String?, keys: KeyLabels = .defaults) {
        super.init(frame: .zero)
        title.font = .systemFont(ofSize: 15, weight: .semibold)
        title.textColor = .labelColor
        for label in [before, after] {
            label.font = .systemFont(ofSize: 13)
            label.textColor = .secondaryLabelColor
        }
        let instruction = NSStackView(views: [before, key, after])
        instruction.spacing = 3
        instruction.alignment = .centerY
        instruction.setCustomSpacing(1, after: key)
        // The keys the table holds now, so a rebind moves them (M13-P2-6).
        let held = [("native.showShortcuts", "Every shortcut"), ("native.showSettings", "Settings")].compactMap { id, text in keys.label(id).map { ($0, text) } }
        let rows = (hotkey.map { [($0, "Open Margin from any app")] } ?? []) + held
        hints = rows.map { chord, text in
            let label = NSTextField(labelWithString: text)
            label.font = .systemFont(ofSize: 12)
            label.textColor = .secondaryLabelColor
            return Hint(keys: KeycapView(chord: chord), label: label)
        }
        let hintRows = NSStackView(views: hints.map { hint in
            let row = NSStackView(views: [hint.keys, hint.label])
            row.spacing = 8
            row.alignment = .centerY
            return row
        })
        hintRows.orientation = .vertical
        hintRows.alignment = .leading
        hintRows.spacing = 8
        // The spacing between the three blocks is FirstRunView's, which holds the same place.
        let stack = NSStackView(views: [title, instruction, hintRows])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.setCustomSpacing(20, after: instruction)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -32),
            stack.topAnchor.constraint(equalTo: topAnchor, constant: 28),
        ])
        setAccessibilityIdentifier("EmptyFolder")
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }
}

/// "No notes match", or why a search found nothing (M24.191), above the Create row (U12).
final class NoMatchView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("NoMatch")

    let label = NSTextField(labelWithString: "No notes match")

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        label.font = .systemFont(ofSize: 12)
        label.textColor = .tertiaryLabelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: centerXAnchor),
            label.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }
}

/// The list's last row while searching: a plus, `Create "x"` and a ↩ keycap (U12).
final class CreateCellView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("CreateCell")

    let title = NSTextField(labelWithString: "")
    let plus = NSImageView()
    let keycap = KeycapView(chord: "↩")

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        plus.image = NSImage(systemSymbolName: "plus", accessibilityDescription: nil)
        plus.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 13, weight: .regular)
        plus.contentTintColor = .secondaryLabelColor
        title.font = .systemFont(ofSize: 13, weight: .semibold)
        title.textColor = .labelColor
        title.lineBreakMode = .byTruncatingTail
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for view in [plus, title, keycap] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        NSLayoutConstraint.activate([
            plus.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            plus.centerYAnchor.constraint(equalTo: centerYAnchor),
            title.leadingAnchor.constraint(equalTo: plus.trailingAnchor, constant: 6),
            title.centerYAnchor.constraint(equalTo: centerYAnchor),
            title.trailingAnchor.constraint(lessThanOrEqualTo: keycap.leadingAnchor, constant: -8),
            keycap.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            keycap.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ text: String) {
        title.stringValue = "Create \"\(text)\""
    }
}
