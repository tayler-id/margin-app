import AppKit

/// The panel's search field. Keyboard focus shows as a brighter neutral surface, never the
/// system's accent ring, as the owner ruled on 2026-11-03.
final class MarginSearchField: NSSearchField {
    static let restFill = NSColor(name: "SearchRest") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.06) : NSColor(white: 0, alpha: 0.04)
    }
    static let focusFill = NSColor(name: "SearchFocus") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.14) : NSColor(white: 0, alpha: 0.09)
    }

    /// Whether the field shows focus now.
    private(set) var showsFocus = false

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        configure()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        configure()
    }

    private func configure() {
        focusRingType = .none
        wantsLayer = true
        refresh()
    }

    override func becomeFirstResponder() -> Bool {
        let took = super.becomeFirstResponder()
        if took { show(focus: true) }
        return took
    }

    override func textDidEndEditing(_ notification: Notification) {
        super.textDidEndEditing(notification)
        show(focus: false)
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        refresh()
    }

    override func layout() {
        super.layout()
        layer?.cornerRadius = bounds.height / 2
    }

    private func show(focus: Bool) {
        showsFocus = focus
        refresh()
    }

    private func refresh() {
        let fill = showsFocus ? Self.focusFill : Self.restFill
        var color = fill.cgColor
        effectiveAppearance.performAsCurrentDrawingAppearance { color = fill.cgColor }
        layer?.backgroundColor = color
    }
}
