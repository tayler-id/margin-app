import AppKit

/// One key or a chord drawn as keycaps, one per key, 2 points apart (SPEC "Panel anatomy", U2).
/// The page's `.keycap` class draws the same key.
final class KeycapView: NSStackView {
    let keys: [String]
    var caps: [Keycap] { arrangedSubviews.compactMap { $0 as? Keycap } }

    init(chord: String) {
        keys = Self.keys(in: chord)
        super.init(frame: .zero)
        orientation = .horizontal
        spacing = 2
        for key in keys { addArrangedSubview(Keycap(key)) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    /// Each modifier glyph is a key of its own, and the rest of the chord is one key.
    static func keys(in chord: String) -> [String] {
        let modifiers: Set<Character> = ["⌃", "⌥", "⇧", "⌘"]
        let held = chord.prefix { modifiers.contains($0) }
        let rest = chord.dropFirst(held.count)
        return held.map(String.init) + (rest.isEmpty ? [] : [String(rest)])
    }
}

/// A single key on a neutral fill with a separatorColor hairline.
final class Keycap: NSView {
    let label: NSTextField
    let padding = NSEdgeInsets(top: 1, left: 5, bottom: 1, right: 5)

    init(_ key: String) {
        label = NSTextField(labelWithString: key)
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 4
        layer?.borderWidth = 1
        label.font = .systemFont(ofSize: 11, weight: .medium)
        // The label color, so a key holds 4.5 to 1 on a chosen row (M24.36).
        label.textColor = .labelColor
        label.alignment = .center
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.topAnchor.constraint(equalTo: topAnchor, constant: padding.top),
            label.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -padding.bottom),
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: padding.left),
            label.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -padding.right),
            widthAnchor.constraint(greaterThanOrEqualToConstant: 18),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override var wantsUpdateLayer: Bool { true }

    override func updateLayer() {
        let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        layer?.backgroundColor = (dark ? NSColor(white: 1, alpha: 0.10) : NSColor(white: 0, alpha: 0.06)).cgColor
        var separator = NSColor.separatorColor.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { separator = NSColor.separatorColor.cgColor }
        layer?.borderColor = separator
    }
}
