import AppKit

extension NSAlert {
    /// Shows the alert as a sheet on `window` and answers with the button chosen. Its fields show
    /// focus by the caret alone and its buttons by their own fill, never the system's blue ring
    /// (SPEC "Visual design rules").
    func answer(over window: NSWindow) async -> NSApplication.ModalResponse {
        turnOffFocusRings()
        return await withCheckedContinuation { done in
            beginSheetModal(for: window) { done.resume(returning: $0) }
        }
    }

    /// The accessory view joins the window only when the alert is laid out, so this lays it out first.
    func turnOffFocusRings() {
        layout()
        var views = window.contentView.map { [$0] } ?? []
        while let view = views.popLast() {
            view.focusRingType = .none
            views += view.subviews
        }
    }
}
