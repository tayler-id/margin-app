import AppKit

@MainActor final class StatusItemController {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let onClick: (NSRect?) -> Void
    private let menu: NSMenu

    /// Left click calls `onClick`; right click shows `menu`.
    init(menu: NSMenu, onClick: @escaping (NSRect?) -> Void) {
        self.onClick = onClick
        self.menu = menu
        guard let button = item.button else { return }
        button.image = NSImage(systemSymbolName: "note.text", accessibilityDescription: "Margin")
        button.image?.isTemplate = true
        button.setAccessibilityIdentifier("MarginStatusItem")
        button.target = self
        button.action = #selector(clicked)
        button.sendAction(on: [.leftMouseUp, .rightMouseUp])
    }

    /// The status item button's frame in screen coordinates, which the panel hangs from.
    var anchor: NSRect? {
        guard let button = item.button, let window = button.window else { return nil }
        return window.convertToScreen(button.convert(button.bounds, to: nil))
    }

    /// Clicks the button the way a mouse click does, sending its action.
    func performClick() {
        item.button?.performClick(nil)
    }

    @objc private func clicked() {
        guard NSApp.currentEvent?.type == .rightMouseUp else {
            onClick(anchor)
            return
        }
        item.menu = menu
        item.button?.performClick(nil)
        item.menu = nil
    }
}
