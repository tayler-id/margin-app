import AppKit

/// The Related list under the note list (M41.2): a hairline, a kicker in the list's section
/// header type, and one row for each note, its title over its folder and closest passage, with
/// Link at its end. A click on a row opens its note. It takes at most two fifths of the column it
/// shares with the note list and shows the closest rows that fit, so with no rows, or room for none,
/// it takes no height (M41.F1).
final class RelatedList: NSView {
    var onOpen: ((NoteID) -> Void)?
    var onLink: ((RelatedNote) -> Void)?

    private let stack = NSStackView()
    private(set) var rows: [RelatedNote] = []
    private var shown: [RelatedNote] = []
    /// The height of the column the list shares with the note list.
    var columnHeight: CGFloat = .infinity {
        didSet { if columnHeight != oldValue { draw() } }
    }

    /// Five at most, and as many as fit in two fifths of `column` below the hairline and the kicker.
    static func rowsThatFit(column: CGFloat, row: CGFloat, chrome: CGFloat) -> Int {
        guard column.isFinite else { return 5 }
        return max(0, min(5, Int(((column * 2 / 5 - chrome) / row).rounded(.down))))
    }

    /// One row's height and the rest of the list's, measured once from the views themselves.
    private static var measured: (row: CGFloat, chrome: CGFloat)?
    private static var metrics: (row: CGFloat, chrome: CGFloat) {
        if let measured { return measured }
        let sample = RelatedNote(id: NoteID(relativePath: "A.md"), title: "A", folder: "", snippet: "A", link: "[[A]]")
        let one = RelatedList(frame: .zero)
        one.show([sample])
        let two = RelatedList(frame: .zero)
        two.show([sample, sample])
        let row = two.fittingSize.height - one.fittingSize.height
        let found = (row: row, chrome: one.fittingSize.height - row)
        measured = found
        return found
    }

    override init(frame: NSRect) {
        super.init(frame: frame)
        setAccessibilityIdentifier("RelatedList")
        setAccessibilityRole(.group)
        setAccessibilityLabel("Related notes")
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 0
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor),
            stack.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ notes: [RelatedNote]) {
        guard notes != rows else { return }
        rows = notes
        draw()
    }

    private func draw() {
        let fit = columnHeight.isFinite ? Self.rowsThatFit(column: columnHeight, row: Self.metrics.row, chrome: Self.metrics.chrome) : 5
        let notes = Array(rows.prefix(fit))
        guard notes != shown || stack.arrangedSubviews.isEmpty != notes.isEmpty else { return }
        shown = notes
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        stack.edgeInsets = NSEdgeInsets()
        guard !notes.isEmpty else { return }
        let hairline = NSBox()
        hairline.boxType = .separator
        let header = SectionHeaderView()
        header.show("Related")
        header.heightAnchor.constraint(equalToConstant: SectionHeaderView.height).isActive = true
        var views: [NSView] = [hairline, header]
        for note in notes {
            let row = RelatedRow(note)
            row.onOpen = { [weak self] in self?.onOpen?(note.id) }
            row.onLink = { [weak self] in self?.onLink?(note) }
            views.append(row)
        }
        for view in views {
            stack.addArrangedSubview(view)
            view.widthAnchor.constraint(equalTo: stack.widthAnchor).isActive = true
        }
        stack.edgeInsets = NSEdgeInsets(top: 0, left: 0, bottom: 6, right: 0)
    }
}

/// One related note. The pointer over it lights a neutral surface, never an accent.
private final class RelatedRow: NSView {
    var onOpen: (() -> Void)?
    var onLink: (() -> Void)?

    private let title = NSTextField(labelWithString: "")
    private let detail = NSTextField(labelWithString: "")
    private let link = NSButton(title: "Link", target: nil, action: nil)
    private var hovered = false {
        didSet { needsDisplay = true }
    }

    init(_ note: RelatedNote) {
        super.init(frame: .zero)
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("\(note.title), \(note.snippet)")
        setAccessibilityIdentifier("RelatedRow")
        title.font = .systemFont(ofSize: 13, weight: .medium)
        title.textColor = .labelColor
        title.stringValue = note.title
        let line = NSMutableAttributedString()
        if !note.folder.isEmpty {
            line.append(NSAttributedString(string: note.folder + " · ", attributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.tertiaryLabelColor]))
        }
        line.append(NSAttributedString(string: note.snippet, attributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.secondaryLabelColor]))
        // An attributed string's own style wraps, whatever the field says, so the line truncates here.
        let style = NSMutableParagraphStyle()
        style.lineBreakMode = .byTruncatingTail
        line.addAttribute(.paragraphStyle, value: style, range: NSRange(location: 0, length: line.length))
        detail.attributedStringValue = line
        for label in [title, detail] {
            label.lineBreakMode = .byTruncatingTail
            label.maximumNumberOfLines = 1
            label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
            label.translatesAutoresizingMaskIntoConstraints = false
            addSubview(label)
        }
        link.isBordered = false
        link.font = .systemFont(ofSize: 12)
        link.contentTintColor = .secondaryLabelColor
        link.target = self
        link.action = #selector(linkClicked)
        link.toolTip = "Put \(note.link) at the caret"
        link.setAccessibilityLabel("Link \(note.title)")
        link.setAccessibilityIdentifier("RelatedLink")
        link.setContentHuggingPriority(.required, for: .horizontal)
        link.setContentCompressionResistancePriority(.required, for: .horizontal)
        link.translatesAutoresizingMaskIntoConstraints = false
        addSubview(link)
        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo: topAnchor, constant: 5),
            title.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            title.trailingAnchor.constraint(lessThanOrEqualTo: link.leadingAnchor, constant: -8),
            detail.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 1),
            detail.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            detail.trailingAnchor.constraint(lessThanOrEqualTo: link.leadingAnchor, constant: -8),
            detail.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -5),
            link.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            link.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
    }

    override func mouseEntered(with event: NSEvent) { hovered = true }
    override func mouseExited(with event: NSEvent) { hovered = false }

    override func mouseUp(with event: NSEvent) {
        if bounds.contains(convert(event.locationInWindow, from: nil)) { onOpen?() }
    }

    override func accessibilityPerformPress() -> Bool {
        onOpen?()
        return true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard hovered else { return }
        NSColor.labelColor.withAlphaComponent(0.06).setFill()
        NSBezierPath(roundedRect: bounds.insetBy(dx: 6, dy: 1), xRadius: 6, yRadius: 6).fill()
    }

    @objc private func linkClicked() { onLink?() }
}
