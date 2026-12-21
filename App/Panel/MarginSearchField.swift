import AppKit

/// The panel's search field: no bezel, border or fill, in 17-point type, inside the search band,
/// which shows focus as a brighter neutral surface, never the system's accent ring, as the owner
/// ruled on 2026-11-03 (SPEC "Panel anatomy", U1).
final class MarginSearchField: NSSearchField {
    /// Whether the field shows focus now.
    private(set) var showsFocus = false
    /// Called when the field takes or loses focus, so the band can show it.
    var onFocusChange: ((Bool) -> Void)?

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
        isBezeled = false
        isBordered = false
        drawsBackground = false
        font = .systemFont(ofSize: 17)
        // The band draws its own magnifier, and Esc clears the field.
        (cell as? NSSearchFieldCell)?.searchButtonCell = nil
        (cell as? NSSearchFieldCell)?.cancelButtonCell = nil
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

    private func show(focus: Bool) {
        showsFocus = focus
        onFocusChange?(focus)
    }
}
