import AppKit
import os

private let log = Logger(subsystem: "com.tayler.margin", category: "panel")

final class MarginPanel: NSPanel {
    /// How many times the panel has opened.
    var openings = 0
    override var canBecomeKey: Bool { true }

    /// The list, the buttons and the folder menu draw no focus ring as they take focus. The search
    /// field shows focus as its own neutral surface.
    @discardableResult
    override func makeFirstResponder(_ responder: NSResponder?) -> Bool {
        (responder as? NSView)?.focusRingType = .none
        return super.makeFirstResponder(responder)
    }

    /// Esc that nothing inside the window took does nothing. The owner asked on 2026-11-16 for a
    /// window that closes only with its X or ⌘W (M40.1).
    override func cancelOperation(_ sender: Any?) {}

    /// Enter Full Screen from the Window menu. The panel grows to fill the screen instead of taking
    /// a full screen Space of its own.
    var onToggleFullScreen: (() -> Void)?
    var isExpanded: () -> Bool = { false }

    override func toggleFullScreen(_ sender: Any?) {
        log.notice("full screen from the menu")
        onToggleFullScreen?()
    }

    override func validateUserInterfaceItem(_ item: any NSValidatedUserInterfaceItem) -> Bool {
        guard item.action == #selector(toggleFullScreen(_:)) else { return super.validateUserInterfaceItem(item) }
        (item as? NSMenuItem)?.title = isExpanded() ? "Exit Full Screen" : "Enter Full Screen"
        return true
    }
}

/// Keeps a resize's new size, and sends the close button through the controller's close, which
/// flushes the open note first. AppKit closing the window itself would skip the flush (M40.1).
/// The green button goes through Enter Full Screen's toggle instead of AppKit's zoom (M40.F4).
private final class WindowWatcher: NSObject, NSWindowDelegate {
    let ended: @MainActor () -> Void
    let closeRequested: @MainActor () -> Void
    let zoomRequested: @MainActor () -> Void
    init(ended: @escaping @MainActor () -> Void, closeRequested: @escaping @MainActor () -> Void, zoomRequested: @escaping @MainActor () -> Void) {
        self.ended = ended
        self.closeRequested = closeRequested
        self.zoomRequested = zoomRequested
    }
    func windowShouldZoom(_ window: NSWindow, toFrame newFrame: NSRect) -> Bool {
        MainActor.assumeIsolated { zoomRequested() }
        return false
    }
    func windowDidEndLiveResize(_ notification: Notification) {
        MainActor.assumeIsolated { ended() }
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        MainActor.assumeIsolated { closeRequested() }
        return false
    }
}

@MainActor final class PanelController {
    static let defaultSize = NSSize(width: 760, height: 540)
    static let minimumSize = NSSize(width: 480, height: 360)
    /// How far Larger Panel and Smaller Panel change each side (M24.581).
    static let sizeStep: CGFloat = 80

    /// The size after a step from the menu (M24.581): `step` points wider and taller, never under
    /// the minimum nor past `visible`.
    static func stepped(_ size: CGSize, by step: CGFloat, within visible: CGSize) -> CGSize {
        CGSize(width: min(max(size.width + step, minimumSize.width), visible.width), height: min(max(size.height + step, minimumSize.height), visible.height))
    }

    /// Larger Panel, Smaller Panel and Default Panel Size in the View menu, the way with no drag to
    /// resize the panel, which its corners do with one.
    func largerPanel(within visible: CGRect) {
        resize(to: Self.stepped(panel.frame.size, by: Self.sizeStep, within: visible.size), within: visible)
    }

    func smallerPanel(within visible: CGRect) {
        resize(to: Self.stepped(panel.frame.size, by: -Self.sizeStep, within: visible.size), within: visible)
    }

    func defaultPanelSize(within visible: CGRect) {
        resize(to: Self.stepped(Self.defaultSize, by: 0, within: visible.size), within: visible)
    }

    /// The panel's part of a saved layout (M24.60): its columns, and its size at rest, which full
    /// screen leaves alone.
    var layout: PanelLayout {
        let size = rememberedSize ?? panel.frame.size
        return PanelLayout(listShown: listShown, foldersShown: foldersShown, width: size.width, height: size.height)
    }

    /// Puts a saved layout's columns back, and its size as Default Panel Size sets one, within `visible`.
    func apply(_ layout: PanelLayout, within visible: CGRect) {
        if layout.listShown != listShown { toggleList() }
        if layout.foldersShown != foldersShown { toggleFolders() }
        resize(to: Self.stepped(CGSize(width: layout.width, height: layout.height), by: 0, within: visible.size), within: visible)
    }

    /// The visible frame of the panel's screen, or of the main screen when it is on none.
    var visibleFrame: CGRect {
        panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? CGRect(origin: .zero, size: Self.defaultSize)
    }

    /// The panel at `size` with its top edge and its center where they were, pulled inside
    /// `visible`, and the size remembered as a resize by its corners is.
    private func resize(to size: CGSize, within visible: CGRect) {
        let frame = panel.frame
        var next = CGRect(x: frame.midX - size.width / 2, y: frame.maxY - size.height, width: size.width, height: size.height)
        next.origin.x = min(max(next.minX, visible.minX), visible.maxX - next.width)
        next.origin.y = min(max(next.minY, visible.minY), visible.maxY - next.height)
        panel.setFrame(next, display: true)
        rememberedSize = size
        rememberSize?(size)
    }
    static let listWidth: CGFloat = 248

    let panel: MarginPanel
    let searchField = MarginSearchField()
    /// The search field, the Return hint and the pin glyph across the top.
    private(set) lazy var band = SearchBand(field: searchField, pin: pinButton)

    private let editor: NSView
    private let list: NSView
    private let listWidth: NSLayoutConstraint
    /// The notes closest in meaning to the section at the caret, under the list (M41.2).
    let related = RelatedList()
    private var columnWatcher: (any NSObjectProtocol)?

    private func fitRelated() {
        guard let content = panel.contentView else { return }
        related.columnHeight = content.frame.height - SearchBand.height
    }
    let divider = NSBox()
    /// The folder column left of the list (M24.47), and the hairline between them. Both take no width while hidden.
    private let folders: NSView
    private let foldersWidth: NSLayoutConstraint
    private let folderDivider = NSBox()
    private lazy var folderDividerWidth = folderDivider.widthAnchor.constraint(equalToConstant: 0)
    /// The solid surface behind the editor column, so its text never sits on whatever the desktop
    /// shows through the glass (SPEC "Panel anatomy", U10).
    let editorSurface = SolidSurface(.textBackgroundColor)
    let editorHeader = EditorHeader()
    private lazy var headerHeight = editorHeader.heightAnchor.constraint(equalToConstant: 0)
    /// Whether a note is open for the header to name.
    private var headerNote = false
    private var firstRun: NSView?
    private(set) var emptyFolder: EmptyFolderView?

    /// The search field spans the top. Below it the note list takes a fixed column on the left,
    /// a hairline divides it from the editor, and the editor takes the rest.
    init(editor: NSView, list: NSView = NSView(), folders: NSView = NSView()) {
        self.editor = editor
        self.list = list
        self.folders = folders
        listWidth = list.widthAnchor.constraint(equalToConstant: Self.listWidth)
        foldersWidth = folders.widthAnchor.constraint(equalToConstant: 0)
        panel = MarginPanel(
            contentRect: NSRect(origin: .zero, size: Self.defaultSize),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        // A window in the middle of the screen, as Automic Vault opens, among the user's other
        // windows and on the Space they are on (M40.1).
        panel.title = "Margin"
        panel.isMovable = true
        panel.level = .normal
        panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        panel.hidesOnDeactivate = false
        panel.animationBehavior = .none
        panel.isReleasedWhenClosed = false
        panel.contentMinSize = Self.minimumSize
        panel.setAccessibilityIdentifier("MarginPanel")
        panel.setAccessibilityLabel("Margin")

        pinButton.isBordered = false
        pinButton.setButtonType(.toggle)
        pinButton.imagePosition = .imageOnly
        pinButton.setAccessibilityIdentifier("PinButton")
        pinButton.translatesAutoresizingMaskIntoConstraints = false
        searchField.placeholderString = "Search or create a note"
        searchField.setAccessibilityIdentifier("SearchField")
        searchField.setAccessibilityLabel("Search or create")
        searchField.translatesAutoresizingMaskIntoConstraints = false
        editor.translatesAutoresizingMaskIntoConstraints = false
        list.translatesAutoresizingMaskIntoConstraints = false
        folders.translatesAutoresizingMaskIntoConstraints = false
        folders.isHidden = true
        folderDivider.boxType = .separator
        folderDivider.translatesAutoresizingMaskIntoConstraints = false
        folderDivider.setContentHuggingPriority(.init(1), for: .vertical)
        folderDivider.isHidden = true
        divider.boxType = .separator
        divider.translatesAutoresizingMaskIntoConstraints = false
        // A separator box hugs its small intrinsic height harder than the window holds its size,
        // which shrank the panel to the search field's height.
        divider.setContentHuggingPriority(.init(1), for: .vertical)
        // Glass behind the band and the list. The editor column covers it with a solid surface.
        let content = NSVisualEffectView()
        content.material = .sidebar
        content.blendingMode = .behindWindow
        content.state = .active
        panel.isOpaque = false
        panel.backgroundColor = .clear
        band.translatesAutoresizingMaskIntoConstraints = false
        editorSurface.translatesAutoresizingMaskIntoConstraints = false
        editorHeader.translatesAutoresizingMaskIntoConstraints = false
        editorHeader.isHidden = true
        related.translatesAutoresizingMaskIntoConstraints = false
        for view in [band, folders, folderDivider, list, related, divider, editorSurface, editorHeader, editor] { content.addSubview(view) }
        NSLayoutConstraint.activate([
            band.topAnchor.constraint(equalTo: content.topAnchor),
            band.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            band.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            band.heightAnchor.constraint(equalToConstant: SearchBand.height),
            folders.topAnchor.constraint(equalTo: band.bottomAnchor),
            folders.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            foldersWidth,
            folders.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            folderDivider.topAnchor.constraint(equalTo: folders.topAnchor),
            folderDivider.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            folderDivider.leadingAnchor.constraint(equalTo: folders.trailingAnchor),
            folderDividerWidth,
            list.topAnchor.constraint(equalTo: band.bottomAnchor),
            list.leadingAnchor.constraint(equalTo: folderDivider.trailingAnchor),
            listWidth,
            list.bottomAnchor.constraint(equalTo: related.topAnchor),
            related.leadingAnchor.constraint(equalTo: list.leadingAnchor),
            related.trailingAnchor.constraint(equalTo: list.trailingAnchor),
            related.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            divider.topAnchor.constraint(equalTo: list.topAnchor),
            divider.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            divider.leadingAnchor.constraint(equalTo: list.trailingAnchor),
            divider.widthAnchor.constraint(equalToConstant: 1),
            editorHeader.topAnchor.constraint(equalTo: list.topAnchor),
            editorHeader.leadingAnchor.constraint(equalTo: divider.trailingAnchor),
            editorHeader.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            headerHeight,
            editorSurface.topAnchor.constraint(equalTo: editorHeader.topAnchor),
            editorSurface.bottomAnchor.constraint(equalTo: editor.bottomAnchor),
            editorSurface.leadingAnchor.constraint(equalTo: editor.leadingAnchor),
            editorSurface.trailingAnchor.constraint(equalTo: editor.trailingAnchor),
            editor.topAnchor.constraint(equalTo: editorHeader.bottomAnchor),
            editor.leadingAnchor.constraint(equalTo: divider.trailingAnchor),
            editor.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            editor.bottomAnchor.constraint(equalTo: content.bottomAnchor),
        ])
        toast.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(toast)
        NSLayoutConstraint.activate([
            toast.centerXAnchor.constraint(equalTo: content.centerXAnchor),
            toast.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -16),
            toast.leadingAnchor.constraint(greaterThanOrEqualTo: content.leadingAnchor, constant: 16),
        ])
        panel.contentView = content
        // The Related list learns the height of the column it shares with the notes whenever the window's size changes (M41.F1).
        content.postsFrameChangedNotifications = true
        columnWatcher = NotificationCenter.default.addObserver(forName: NSView.frameDidChangeNotification, object: content, queue: nil) { [weak self] _ in
            MainActor.assumeIsolated { self?.fitRelated() }
        }
        fitRelated()
        // Starting pinned and toggling twice sets the glyph, label and tint once, in one place.
        togglePin()
        togglePin()
        pinButton.target = self
        pinButton.action = #selector(pinClicked)
        panel.onToggleFullScreen = { [weak self] in self?.toggleExpanded() }
        panel.isExpanded = { [weak self] in self?.isExpanded ?? false }
        let watcher = WindowWatcher(ended: { [weak self] in
            guard let self, !isExpanded else { return }
            rememberedSize = panel.frame.size
            endedResize()
        }, closeRequested: { [weak self] in self?.close() }, zoomRequested: { [weak self] in
            log.notice("full screen from the green button")
            self?.toggleExpanded()
        })
        resizeWatcher = watcher
        panel.delegate = watcher
        _ = titleBar
    }

    @objc private func pinClicked() {
        togglePin()
    }

    /// A panel that is closing counts as closed, so the hotkey pressed during the flush and the
    /// fade opens it again (M8-P3-5).
    var isOpen: Bool { (visible?() ?? panel.isVisible) && closing == nil }
    /// Stands in for the panel's own visibility in a test, which puts nothing on the screen.
    var visible: (() -> Bool)?
    /// Whether the window sits in the Dock. A minimized window is not visible, so `isOpen` is false
    /// for it. Tests replace it.
    var minimized: @MainActor (NSPanel) -> Bool = { $0.isMiniaturized }
    /// Brings a minimized window back out of the Dock. Tests replace it.
    var deminiaturize: @MainActor (NSPanel) -> Void = { $0.deminiaturize(nil) }
    /// The close under way, until the panel opens again.
    private var closing: Once?

    /// Ends a fade-out, unless the panel opened again since it began.
    static func finishFadeOut(_ panel: MarginPanel, resting: NSRect, since: Int) {
        guard panel.openings == since else { return }
        panel.orderOut(nil)
        panel.setFrame(resting, display: false)
        panel.alphaValue = 1
    }

    /// Takes the panel off the screen, fading and sliding it unless Reduce Motion is on. Tests
    /// replace it to see when that happens.
    var orderOut: @MainActor (NSPanel) -> Void = { panel in
        let resting = panel.frame
        let step = PanelMotion.closing(from: resting, reduceMotion: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
        guard step.duration > 0 else {
            panel.orderOut(nil)
            return
        }
        let since = (panel as? MarginPanel)?.openings
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = step.duration
            panel.animator().setFrame(step.frame, display: true)
            panel.animator().alphaValue = step.alpha
        }, completionHandler: {
            MainActor.assumeIsolated {
                if let margin = panel as? MarginPanel, let since {
                    PanelController.finishFadeOut(margin, resting: resting, since: since)
                } else {
                    panel.orderOut(nil)
                    panel.setFrame(resting, display: false)
                    panel.alphaValue = 1
                }
            }
        })
    }

    /// How long a close waits for the flush before the panel leaves the screen anyway. A page that
    /// has not answered by then keeps flushing after the panel is gone, up to 2 s a step.
    static let flushWait: Duration = .milliseconds(200)

    /// The version and the update button at the title bar's trailing end (M40.3).
    lazy var titleBar = TitleBar(window: panel, version: Self.runningVersion)
    static var runningVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }

    /// The pin glyph beside the search field. ⌃⌘P toggles it too.
    let pinButton = NSButton()
    private(set) var isPinned = false

    /// Keeps the window above other apps' windows, or puts it back among them (M40.2).
    func togglePin() {
        isPinned.toggle()
        panel.level = isPinned ? .floating : .normal
        pinButton.state = isPinned ? .on : .off
        let label = isPinned ? "Stop keeping on top" : "Keep on top"
        pinButton.image = NSImage(systemSymbolName: isPinned ? "pin.fill" : "pin", accessibilityDescription: label)
        pinButton.setAccessibilityLabel(label)
        pinButton.contentTintColor = isPinned ? .labelColor : .secondaryLabelColor
    }

    /// Keeps the size the user resized the panel to.
    var rememberSize: ((CGSize) -> Void)?
    private var resizeWatcher: WindowWatcher?

    func endedResize() {
        rememberSize?(panel.frame.size)
    }

    /// The size the panel opens at: the one the user left it at, never under the minimum.
    static func openingSize(remembered: CGSize?) -> CGSize {
        guard let remembered else { return defaultSize }
        return CGSize(width: max(remembered.width, minimumSize.width), height: max(remembered.height, minimumSize.height))
    }

    /// Set from the kept size at launch, and on each resize.
    var rememberedSize: CGSize?

    /// The editor header shows `note`, and goes away with no note open, which gives the editor its height.
    func showHeader(_ note: NoteMeta?, pinned: Bool) {
        headerNote = note != nil
        editorHeader.show(note, pinned: pinned)
        placeHeader()
    }

    private func placeHeader() {
        let shown = headerNote && firstRun == nil
        editorHeader.isHidden = !shown
        headerHeight.constant = shown ? EditorHeader.height : 0
    }

    /// Shows `view` where the editor sits until showEditor() is called.
    /// Puts the folder question in the window and opens the window to ask it, when it is not open.
    func askOnFirstRun(_ view: NSView) {
        showFirstRun(view)
        if !isOpen { open() }
    }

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
        editorSurface.isHidden = true
        firstRun = view
        placeList()
        placeHeader()
    }

    /// The view for an empty notes folder, on the editor's surface in the editor's place (U12).
    func showEmptyFolder(_ view: EmptyFolderView) {
        guard let content = panel.contentView else { return }
        emptyFolder?.removeFromSuperview()
        view.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(view, positioned: .below, relativeTo: toast)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: editor.topAnchor),
            view.bottomAnchor.constraint(equalTo: editor.bottomAnchor),
            view.leadingAnchor.constraint(equalTo: editor.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: editor.trailingAnchor),
        ])
        editor.isHidden = true
        emptyFolder = view
        let fade = PanelMotion.fade(reduceMotion: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
        guard fade > 0 else { return }
        view.alphaValue = 0
        NSAnimationContext.runAnimationGroup { context in
            context.duration = fade
            view.animator().alphaValue = 1
        }
    }

    func hideEmptyFolder() {
        emptyFolder?.removeFromSuperview()
        emptyFolder = nil
        editor.isHidden = firstRun != nil
    }

    func showEditor() {
        firstRun?.removeFromSuperview()
        firstRun = nil
        editor.isHidden = emptyFolder != nil
        editorSurface.isHidden = false
        placeList()
        placeHeader()
    }

    /// ⌘L: the caret goes to the search field with its text selected, so typing replaces it.
    /// False while ⌘\ has the note list hidden, which gives the editor the panel's full width.
    private(set) var listShown = true

    /// Whether the list was showing when Focus Mode began, and nil outside Focus Mode.
    private var listBeforeFocus: Bool?

    /// Focus Mode (M17.1) hides the note list on the way in and puts it back on the way out, when
    /// it was showing before and is hidden still. ⌘\ keeps working in between.
    func setFocusMode(_ on: Bool) {
        if on, listBeforeFocus == nil {
            listBeforeFocus = listShown
            foldersBeforeFocus = foldersShown
            if listShown { toggleList() }
            if foldersShown { toggleFolders() }
        } else if !on, let before = listBeforeFocus {
            listBeforeFocus = nil
            if before, !listShown { toggleList() }
            if foldersBeforeFocus == true, !foldersShown { toggleFolders() }
            foldersBeforeFocus = nil
        }
    }

    /// Whether ⌃⌘S has the folder column showing (M24.47).
    private(set) var foldersShown = false

    /// Whether the folders were showing when Focus Mode began, and nil outside Focus Mode.
    private var foldersBeforeFocus: Bool?

    /// ⌃⌘S: shows the folder column and its hairline left of the list, or hides them.
    func toggleFolders() {
        foldersShown.toggle()
        placeList()
    }

    /// ⌘\: hides the note list and its divider, or shows them again.
    func toggleList() {
        listShown.toggle()
        placeList()
        listWidth.constant = listShown ? Self.listWidth : 0
    }

    /// The list and its divider show when ⌘\ has them shown and no first-run view covers them,
    /// so nothing that toggles the list can show it over first run (M17.F2).
    private func placeList() {
        let hidden = !listShown || firstRun != nil
        list.isHidden = hidden
        divider.isHidden = hidden
        let noFolders = !foldersShown || firstRun != nil
        folders.isHidden = noFolders
        folderDivider.isHidden = noFolders
        foldersWidth.constant = noFolders ? 0 : FolderColumn.width
        folderDividerWidth.constant = noFolders ? 0 : 1
    }

    /// The message at the bottom of the panel, such as Undo after a note goes to the Trash.
    let toast = ToastView()
    private var toastShown = 0

    /// True when the note list or the search field holds focus, where ⌘⌫ moves a note to the
    /// Trash. In the editor ⌘⌫ deletes to the start of the line.
    var listOrSearchHasFocus: Bool {
        if searchField.currentEditor() != nil { return true }
        return (panel.firstResponder as? NSView)?.isDescendant(of: list) ?? false
    }

    /// Shows `text` with one action for `duration`. The action runs at most once and hides the
    /// toast. A newer toast replaces an older one, and only its own timer hides it.
    func showToast(_ text: String, action: String, for duration: Duration = .seconds(8), onAction: @escaping @MainActor () -> Void) {
        toastShown += 1
        let shown = toastShown
        toast.label.stringValue = text
        toast.button.title = action
        toast.onAction = { [weak self] in
            self?.hideToast()
            onAction()
        }
        toast.isHidden = false
        Task { [weak self] in
            try? await Task.sleep(for: duration)
            guard let self, toastShown == shown else { return }
            hideToast()
        }
    }

    func hideToast() {
        toast.isHidden = true
        toast.onAction = nil
    }

    /// ⇧⌘P: `page` takes the keyboard for the palette's field, and the panel remembers who had it.
    /// ⇧⌘P: the page's field needs the keyboard, so the web view takes it first.
    /// A page that cannot show the palette, as while it reloads, gives the keyboard back (M13-P3-5).
    func showPalette(_ page: NSView, send: () async throws -> Void) async {
        giveKeysToPalette(page)
        do {
            try await send()
        } catch {
            paletteClosed(restore: true)
        }
    }

    func giveKeysToPalette(_ page: NSView) {
        if beforePalette == nil { beforePalette = searchField.currentEditor() != nil ? searchField : panel.firstResponder }
        palettePage = page
        panel.makeFirstResponder(page)
    }

    /// `restore` is false when a command ran in the page, which leaves the caret in the note. A menu
    /// key can move the keyboard while the palette is open, and that move stands.
    func paletteClosed(restore: Bool) {
        let pageHasKeys = palettePage.map { (panel.firstResponder as? NSView)?.isDescendant(of: $0) == true } ?? false
        if restore, pageHasKeys, let beforePalette { panel.makeFirstResponder(beforePalette) }
        beforePalette = nil
        palettePage = nil
    }

    func focusSearch() {
        panel.makeFirstResponder(searchField)
        searchField.currentEditor()?.selectAll(nil)
    }

    /// ⌃⌥N, the status item and the Dock: a closed window opens, and an open one comes to the
    /// front, out of the Dock when it was minimized. None of them closes it (M40.1).
    func show() {
        if closing == nil, minimized(panel) {
            deminiaturize(panel)
        } else if !isOpen {
            return open()
        }
        activate()
        present(panel)
    }

    /// Opens a closed window and closes an open one, for the debug `margin://toggle` the e2e tests send.
    func toggle() {
        if isOpen { close() } else { open() }
    }

    /// Opens the window in the middle of the screen the pointer is on, at the size it was left.
    func open() {
        // A close under way leaves the panel where it is.
        closing?.done = true
        closing = nil
        panel.openings += 1
        let screens = NSScreen.screens.map { ScreenGeometry(frame: $0.frame, visibleFrame: $0.visibleFrame) }
        let frame = PanelPosition.frame(size: Self.openingSize(remembered: rememberedSize ?? panel.frame.size), pointer: NSEvent.mouseLocation, screens: screens)
        if frame == nil { panel.center() }
        let resting = frame ?? panel.frame
        let step = PanelMotion.opening(to: resting, reduceMotion: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
        panel.setFrame(step.frame, display: false)
        panel.alphaValue = step.alpha
        activate()
        tookFocus = true
        present(panel)
        if step.duration > 0 {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = step.duration
                panel.animator().setFrame(resting, display: true)
                panel.animator().alphaValue = 1
            }
        }
        panel.makeFirstResponder(searchField)
        watchFullScreenKeys()
        onOpened?(panel, searchField.currentEditor() != nil)
    }

    /// Makes Margin the active app as the panel opens, so dictation and other text input reach it.
    /// Tests replace it.
    var activate: @MainActor () -> Void = {
        NSApp.unhide(nil)
        NSApp.activate()
    }
    /// Gives focus back to the app the user was in as the panel closes, by hiding Margin, unless a
    /// Margin window such as Settings is still open. Tests replace it.
    var yieldFocus: @MainActor () -> Void = {
        guard NSApp.isActive, !NSApp.windows.contains(where: { $0.isVisible && $0.styleMask.contains(.titled) && !($0 is NSPanel) }) else { return }
        NSApp.hide(nil)
    }
    /// Puts the panel on screen. Tests replace it, so no window shows.
    var present: @MainActor (NSPanel) -> Void = { $0.makeKeyAndOrderFront(nil) }
    /// The frame a full screen panel fills. Tests replace it.
    var screenFrame: @MainActor (NSPanel) -> NSRect? = { ($0.screen ?? NSScreen.main)?.visibleFrame }
    /// Where the panel sat before it went full screen, or nil when it is not full screen.
    /// Says whether the panel fills the screen, which the page's text follows. Tests replace it.
    var onExpandedChange: ((Bool) -> Void)?
    private(set) var expandedFrom: NSRect? {
        didSet {
            editorHeader.show(expanded: expandedFrom != nil)
            if (oldValue != nil) != (expandedFrom != nil) { onExpandedChange?(expandedFrom != nil) }
        }
    }
    private var tookFocus = false
    private var beforePalette: NSResponder?
    private var palettePage: NSView?
    /// The panel closed with the palette open. A page in an ordered-out panel may never hear of it.
    var onClosedOverPalette: (() -> Void)?
    private var fullScreenKeys: Any?
    private static let fKeyCode: UInt16 = 3
    private static let globeKeyCode: UInt16 = 63
    var isExpanded: Bool { expandedFrom != nil }

    /// Globe-F, ⌃⌘F and ⌘⇧F until keybindings.json says otherwise.
    var fullScreenChords = [KeyChord(key: "f", mods: [.ctrl, .cmd]), KeyChord(key: "f", mods: [.fn]), KeyChord(key: "f", mods: [.shift, .cmd])]

    /// One more modifier makes it some other shortcut.
    func isFullScreenKey(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift, .function])
        let mods = [(NSEvent.ModifierFlags.control, KeyMod.ctrl), (.option, .alt), (.shift, .shift), (.command, .cmd), (.function, .fn)].filter { flags.contains($0.0) }.map(\.1)
        // The key under the Shift, as the recorder stores it, so ⇧⌘8 is 8 and not * (M13-P3-3).
        let key = ChordRecorder.key(of: event)
        return fullScreenChords.contains { $0.key == key && Set($0.mods) == Set(mods) }
    }

    /// Takes Globe-F and ⌃⌘F ahead of the page and the menus, and returns any other key. A held key
    /// repeats, and a repeat is swallowed so the panel does not flicker and the page types nothing.
    func takeFullScreenKey(_ event: NSEvent) -> NSEvent? {
        trace(event)
        guard event.window === panel, isFullScreenKey(event) else { return event }
        if !event.isARepeat {
            log.notice("full screen from a key")
            toggleExpanded()
        }
        return nil
    }

    /// Logs a chord on the F key, so a shortcut that does nothing shows where it stopped (M11.9).
    /// Plain typing never reaches the log.
    private func trace(_ event: NSEvent) {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift, .function])
        guard event.keyCode == Self.fKeyCode, !flags.isDisjoint(with: [.command, .control, .function]) else { return }
        let place = event.window === panel ? "the panel" : "another window"
        log.notice("F key, flags \(flags.rawValue, privacy: .public), in \(place, privacy: .public), panel key \(self.panel.isKeyWindow, privacy: .public), app active \(NSApp.isActive, privacy: .public)")
    }

    private func watchFullScreenKeys() {
        guard fullScreenKeys == nil else { return }
        fullScreenKeys = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged]) { [weak self] event in
            guard let self else { return event }
            guard event.type == .keyDown else {
                if event.keyCode == Self.globeKeyCode { log.notice("Globe key \(event.modifierFlags.contains(.function) ? "down" : "up", privacy: .public)") }
                return event
            }
            return takeFullScreenKey(event)
        }
    }

    private func stopWatchingFullScreenKeys() {
        if let fullScreenKeys { NSEvent.removeMonitor(fullScreenKeys) }
        fullScreenKeys = nil
    }

    /// Globe-F and ⌃⌘F: the panel fills the screen as a writing view, and the same keys put it back.
    func toggleExpanded() {
        let animate = panel.isVisible && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        if let back = expandedFrom {
            expandedFrom = nil
            panel.setFrame(back, display: true, animate: animate)
        } else if let screen = screenFrame(panel) {
            expandedFrom = panel.frame
            rememberedSize = panel.frame.size
            panel.setFrame(screen, display: true, animate: animate)
        }
        log.notice("panel frame \(NSStringFromRect(self.panel.frame), privacy: .public), expanded \(self.isExpanded, privacy: .public)")
    }

    /// Called after every open with the panel and whether the search field holds focus.
    var onOpened: ((NSWindow, Bool) -> Void)?

    /// Runs before the panel orders out, so the open note is flushed first.
    var beforeClose: (() async -> Void)?

    @MainActor private final class Once {
        var done = false
    }

    /// Orders the panel out once `beforeClose` finishes, or after `flushWait` when it has not, so a
    /// stuck web view never keeps the panel on screen. The returned task ends when the flush does.
    @discardableResult
    func close() -> Task<Void, Never> {
        let gone = Once()
        closing = gone
        let leave = { @MainActor [weak self] in
            guard let self, !gone.done else { return }
            gone.done = true
            stopWatchingFullScreenKeys()
            expandedFrom = nil
            if beforePalette != nil {
                paletteClosed(restore: false)
                onClosedOverPalette?()
            }
            orderOut(panel)
            if tookFocus {
                tookFocus = false
                yieldFocus()
            }
        }
        let flush = Task { [beforeClose] in await beforeClose?() }
        Task { @MainActor in
            try? await Task.sleep(for: Self.flushWait)
            leave()
        }
        return Task { @MainActor in
            await flush.value
            leave()
        }
    }
}
