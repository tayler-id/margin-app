import AppKit

final class MarginPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

@MainActor final class PanelController {
    static let defaultSize = NSSize(width: 760, height: 540)
    static let minimumSize = NSSize(width: 480, height: 360)

    let panel: MarginPanel
    let searchField = NSSearchField()

    private let editor: NSView
    private var firstRun: NSView?

    init(editor: NSView) {
        self.editor = editor
        panel = MarginPanel(
            contentRect: NSRect(origin: .zero, size: Self.defaultSize),
            styleMask: [.nonactivatingPanel, .titled, .fullSizeContentView, .resizable],
            backing: .buffered,
            defer: false
        )
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isMovable = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.hidesOnDeactivate = false
        panel.animationBehavior = .none
        panel.isReleasedWhenClosed = false
        panel.contentMinSize = Self.minimumSize
        panel.setAccessibilityIdentifier("MarginPanel")
        panel.standardWindowButton(.closeButton)?.isHidden = true
        panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
        panel.standardWindowButton(.zoomButton)?.isHidden = true

        searchField.placeholderString = "Search or create"
        searchField.setAccessibilityIdentifier("SearchField")
        searchField.translatesAutoresizingMaskIntoConstraints = false
        editor.translatesAutoresizingMaskIntoConstraints = false
        let content = NSView()
        content.addSubview(searchField)
        content.addSubview(editor)
        NSLayoutConstraint.activate([
            searchField.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
            searchField.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 12),
            searchField.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -12),
            editor.topAnchor.constraint(equalTo: searchField.bottomAnchor, constant: 8),
            editor.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            editor.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            editor.bottomAnchor.constraint(equalTo: content.bottomAnchor),
        ])
        panel.contentView = content
    }

    var isOpen: Bool { panel.isVisible }

    /// Shows `view` where the editor sits until showEditor() is called.
    func showFirstRun(_ view: NSView) {
        guard let content = panel.contentView else { return }
        firstRun?.removeFromSuperview()
        view.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: editor.topAnchor),
            view.bottomAnchor.constraint(equalTo: editor.bottomAnchor),
            view.leadingAnchor.constraint(equalTo: editor.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: editor.trailingAnchor),
        ])
        editor.isHidden = true
        firstRun = view
    }

    func showEditor() {
        firstRun?.removeFromSuperview()
        firstRun = nil
        editor.isHidden = false
    }

    func toggle(below anchor: NSRect?) {
        if isOpen { close() } else { open(below: anchor) }
    }

    func open(below anchor: NSRect?) {
        if let anchor, let screen = NSScreen.screens.first(where: { $0.frame.intersects(anchor) }) ?? NSScreen.main {
            let size = panel.frame.size
            let visible = screen.visibleFrame
            var x = anchor.midX - size.width / 2
            x = min(max(x, visible.minX + 8), visible.maxX - size.width - 8)
            let y = visible.maxY - 4 - size.height
            panel.setFrameOrigin(NSPoint(x: x, y: y))
        } else {
            panel.center()
        }
        panel.makeKeyAndOrderFront(nil)
        panel.makeFirstResponder(searchField)
        onOpened?(panel, searchField.currentEditor() != nil)
    }

    /// Called after every open with the panel and whether the search field holds focus.
    var onOpened: ((NSWindow, Bool) -> Void)?

    /// Runs before the panel orders out, so the open note is flushed first.
    var beforeClose: (() async -> Void)?

    /// Orders the panel out after `beforeClose` finishes. Tests await the returned task.
    @discardableResult
    func close() -> Task<Void, Never> {
        Task { [panel, beforeClose] in
            await beforeClose?()
            panel.orderOut(nil)
        }
    }
}
