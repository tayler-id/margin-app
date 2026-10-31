import AppKit

final class MarginPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

@MainActor final class PanelController {
    static let defaultSize = NSSize(width: 760, height: 540)
    static let minimumSize = NSSize(width: 480, height: 360)
    static let listWidth: CGFloat = 248

    let panel: MarginPanel
    let searchField = NSSearchField()

    private let editor: NSView
    private let list: NSView
    private var firstRun: NSView?

    /// The search field spans the top. Below it the note list takes a fixed column on the left,
    /// a hairline divides it from the editor, and the editor takes the rest.
    init(editor: NSView, list: NSView = NSView()) {
        self.editor = editor
        self.list = list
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
        list.translatesAutoresizingMaskIntoConstraints = false
        let divider = NSBox()
        divider.boxType = .separator
        divider.translatesAutoresizingMaskIntoConstraints = false
        // A separator box hugs its small intrinsic height harder than the window holds its size,
        // which shrank the panel to the search field's height.
        divider.setContentHuggingPriority(.init(1), for: .vertical)
        let content = NSView()
        for view in [searchField, list, divider, editor] { content.addSubview(view) }
        NSLayoutConstraint.activate([
            searchField.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
            searchField.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 12),
            searchField.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -12),
            list.topAnchor.constraint(equalTo: searchField.bottomAnchor, constant: 8),
            list.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            list.widthAnchor.constraint(equalToConstant: Self.listWidth),
            list.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            divider.topAnchor.constraint(equalTo: list.topAnchor),
            divider.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            divider.leadingAnchor.constraint(equalTo: list.trailingAnchor),
            divider.widthAnchor.constraint(equalToConstant: 1),
            editor.topAnchor.constraint(equalTo: list.topAnchor),
            editor.leadingAnchor.constraint(equalTo: divider.trailingAnchor),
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
            view.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: editor.trailingAnchor),
        ])
        editor.isHidden = true
        list.isHidden = true
        firstRun = view
    }

    func showEditor() {
        firstRun?.removeFromSuperview()
        firstRun = nil
        editor.isHidden = false
        list.isHidden = false
    }

    /// ⌘L: the caret goes to the search field with its text selected, so typing replaces it.
    func focusSearch() {
        panel.makeFirstResponder(searchField)
        searchField.currentEditor()?.selectAll(nil)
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
