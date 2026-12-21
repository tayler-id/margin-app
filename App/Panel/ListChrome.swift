import AppKit

/// The 28-point footer under the note list (SPEC "Panel anatomy", U7): a hairline along the top,
/// level with the editor's counts bar, the note count on the left and New Note on the right.
final class ListFooter: NSView {
    static let height: CGFloat = 28

    let count = NSTextField(labelWithString: "")
    let newNote = NSButton()

    func showKeys(_ labels: KeyLabels) {
        newNote.toolTip = ["New Note", labels.label("native.newNote")].compactMap(\.self).joined(separator: " ")
    }
    /// Fills exactly its frame, unlike a separator NSBox, whose frame runs past the line it draws.
    let hairline = SolidSurface(.separatorColor)

    init() {
        super.init(frame: .zero)
        count.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
        count.textColor = .secondaryLabelColor
        count.lineBreakMode = .byTruncatingTail
        count.setAccessibilityIdentifier("NoteCount")
        newNote.image = NSImage(systemSymbolName: "square.and.pencil", accessibilityDescription: "New Note")
        newNote.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 14, weight: .regular)
        newNote.contentTintColor = .secondaryLabelColor
        newNote.isBordered = false
        newNote.imagePosition = .imageOnly
        newNote.action = #selector(AppDelegate.newNote(_:))
        // A tooltip is plain system text, so the chord shows as glyphs rather than a keycap.
        newNote.toolTip = "New Note ⌘N"
        newNote.setAccessibilityLabel("New Note")
        newNote.setAccessibilityIdentifier("FooterNewNote")
        for view in [hairline, count, newNote] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        count.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: Self.height),
            hairline.topAnchor.constraint(equalTo: topAnchor),
            hairline.leadingAnchor.constraint(equalTo: leadingAnchor),
            hairline.trailingAnchor.constraint(equalTo: trailingAnchor),
            hairline.heightAnchor.constraint(equalToConstant: 1),
            count.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            count.centerYAnchor.constraint(equalTo: centerYAnchor, constant: 0.5),
            count.trailingAnchor.constraint(lessThanOrEqualTo: newNote.leadingAnchor, constant: -8),
            newNote.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            newNote.centerYAnchor.constraint(equalTo: count.centerYAnchor),
            newNote.widthAnchor.constraint(equalToConstant: 24),
            newNote.heightAnchor.constraint(equalToConstant: 24),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }
}
