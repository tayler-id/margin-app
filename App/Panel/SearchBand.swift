import AppKit

/// The top of the panel: a 52-point band across its full width with a magnifier, a bezel-less
/// 17-point search field, the Return hint and the pin glyph, ended by a hairline. While the field
/// holds focus the band takes a neutral fill, never a ring (SPEC "Panel anatomy", U1 and U3).
final class SearchBand: NSView {
    static let height: CGFloat = 52
    static let focusFill = NSColor(name: "SearchBandFocus") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.06) : NSColor(white: 0, alpha: 0.035)
    }
    /// Where the field sits so its text starts 44 points in, after the field editor's own inset.
    static let fieldLeading: CGFloat = 44

    let hairline = NSBox()
    let magnifier = NSImageView()
    let hint = NSStackView()
    let hintKey = KeycapView(chord: "↩")
    let hintLabel = NSTextField(labelWithString: "")
    private let field: MarginSearchField

    var fill: CGColor? { layer?.backgroundColor }

    init(field: MarginSearchField, pin: NSButton) {
        self.field = field
        super.init(frame: .zero)
        wantsLayer = true
        magnifier.image = NSImage(systemSymbolName: "magnifyingglass", accessibilityDescription: nil)
        magnifier.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 15, weight: .regular)
        magnifier.contentTintColor = .secondaryLabelColor
        hairline.boxType = .separator
        hintLabel.font = .systemFont(ofSize: 12)
        hintLabel.textColor = .secondaryLabelColor
        hint.orientation = .horizontal
        hint.spacing = 6
        hint.setViews([hintKey, hintLabel], in: .leading)
        hint.isHidden = true
        pin.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 16, weight: .regular)
        for view in [magnifier, field, hint, pin, hairline] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        NSLayoutConstraint.activate([
            magnifier.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 18),
            magnifier.centerYAnchor.constraint(equalTo: centerYAnchor),
            field.leadingAnchor.constraint(equalTo: leadingAnchor, constant: Self.fieldLeading),
            field.centerYAnchor.constraint(equalTo: centerYAnchor),
            field.trailingAnchor.constraint(equalTo: hint.leadingAnchor, constant: -12),
            // The hint ends 12 points before the pin glyph, which sits 6 points inside its hit area.
            hint.trailingAnchor.constraint(equalTo: pin.leadingAnchor, constant: -6),
            hint.centerYAnchor.constraint(equalTo: centerYAnchor),
            // The 28-point hit area ends 8 points in, so the 16-point glyph ends 14 points in.
            pin.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            pin.centerYAnchor.constraint(equalTo: centerYAnchor),
            pin.widthAnchor.constraint(equalToConstant: 28),
            pin.heightAnchor.constraint(equalToConstant: 28),
            hairline.leadingAnchor.constraint(equalTo: leadingAnchor),
            hairline.trailingAnchor.constraint(equalTo: trailingAnchor),
            hairline.bottomAnchor.constraint(equalTo: bottomAnchor),
            hairline.heightAnchor.constraint(equalToConstant: 1),
        ])
        field.onFocusChange = { [weak self] _ in self?.refresh() }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(hint action: NoteListController.ReturnAction?) {
        hint.isHidden = action == nil
        hintLabel.stringValue = action == .create ? "Create" : "Open"
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        refresh()
    }

    private func refresh() {
        guard field.showsFocus else {
            layer?.backgroundColor = nil
            return
        }
        var color = Self.focusFill.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { color = Self.focusFill.cgColor }
        layer?.backgroundColor = color
    }
}
