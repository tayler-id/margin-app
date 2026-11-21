import AppKit

/// One of the three mode buttons, 26 by 22 points. The active one sits on a neutral fill with a
/// labelColor symbol, a custom group rather than NSSegmentedControl, which may tint its selected
/// segment with the accent (U11).
final class ModeButton: NSButton {
    static let activeFill = NSColor(name: "ModeButtonActive") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.14) : NSColor(white: 0, alpha: 0.08)
    }

    let mode: EditorMode
    let name: String
    var isActive = false {
        didSet { refresh() }
    }

    init(_ mode: EditorMode, name: String, symbol: String, key: String) {
        self.mode = mode
        self.name = name
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 6
        isBordered = false
        title = ""
        image = NSImage(systemSymbolName: symbol, accessibilityDescription: name)
        symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 13, weight: .regular)
        imagePosition = .imageOnly
        // A tooltip is plain system text, so the chord shows as glyphs rather than a keycap.
        toolTip = "\(name) \(key)"
        setAccessibilityLabel(name)
        setAccessibilityIdentifier("Mode\(name)")
        translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            widthAnchor.constraint(equalToConstant: 26),
            heightAnchor.constraint(equalToConstant: 22),
        ])
        refresh()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    /// A symbol's own insets grew each button's frame by a different amount, and the fill follows the frame.
    override var alignmentRectInsets: NSEdgeInsets { NSEdgeInsetsZero }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        refresh()
    }

    private func refresh() {
        contentTintColor = isActive ? .labelColor : .secondaryLabelColor
        setAccessibilitySelected(isActive)
        var fill = NSColor.clear.cgColor
        if isActive { effectiveAppearance.performAsCurrentDrawingAppearance { fill = Self.activeFill.cgColor } }
        layer?.backgroundColor = fill
    }
}

/// The 38-point bar over the editor column (SPEC "Panel anatomy", U11): the open note's folder and
/// title, the mode buttons and the note menu, with a hairline along the bottom.
final class EditorHeader: NSView {
    enum Action: Equatable { case pin, rename, reveal, copyHTML, share, export, print, fullScreen, help, trash, stopRecording, command(String) }

    static let height: CGFloat = 38

    /// Record Audio's place in the bar (M41.10): a dot, the time it has run and Stop, shown only while
    /// Margin records. The dot is the bar's one color, since a recording is live (U11's rule on color).
    let recording = NSStackView()
    let recordingTime = NSTextField(labelWithString: "")
    let stopRecording = NSButton(title: "Stop", target: nil, action: nil)
    private let recordingDot = SolidSurface(.systemRed)
    private var recordingClock: Timer?

    /// A recording's length as a clock: minutes and seconds, and hours once there are any.
    static func elapsed(_ seconds: TimeInterval) -> String {
        let whole = max(0, Int(seconds))
        let (hours, minutes, rest) = (whole / 3600, whole / 60 % 60, whole % 60)
        return hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
    }

    /// Shows the recording that started at `since`, its clock ticking each second, or hides it for nil.
    func showRecording(since: Date?, now: Date) {
        recordingClock?.invalidate()
        recordingClock = nil
        guard let since else {
            recording.isHidden = true
            return
        }
        recording.isHidden = false
        recordingTime.stringValue = Self.elapsed(now.timeIntervalSince(since))
        recordingClock = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.recordingTime.stringValue = Self.elapsed(Date().timeIntervalSince(since)) }
        }
    }

    let folder = NSTextField(labelWithString: "")
    let title = NSButton()
    let modes = [
        ModeButton(.edit, name: "Editor", symbol: "text.alignleft", key: "⌘1"),
        ModeButton(.split, name: "Split", symbol: "rectangle.split.2x1", key: "⌘2"),
        ModeButton(.preview, name: "Preview", symbol: "eye", key: "⌘3"),
    ]
    let noteMenu = NSPopUpButton(frame: .zero, pullsDown: true)

    /// The mode buttons' tooltips name the keys the table holds now.
    func showKeys(_ labels: KeyLabels) {
        let ids: [EditorMode: String] = [.edit: "native.showEditor", .split: "native.showEditorAndPreview", .preview: "native.showPreview"]
        for button in modes {
            button.toolTip = [button.name, ids[button.mode].flatMap(labels.label)].compactMap(\.self).joined(separator: " ")
        }
    }
    let fullScreenItem = NSMenuItem(title: "Enter Full Screen", action: nil, keyEquivalent: "")
    let hairline = SolidSurface(.separatorColor)
    /// Called with the mode a button asks for.
    var onMode: ((EditorMode) -> Void)?
    /// Called with what the title or the note menu asks for.
    var onAction: ((Action) -> Void)?
    private let pinItem = NSMenuItem(title: "Pin Note", action: nil, keyEquivalent: "")

    init() {
        super.init(frame: .zero)
        folder.font = .systemFont(ofSize: 12)
        folder.textColor = .tertiaryLabelColor
        folder.lineBreakMode = .byTruncatingHead
        folder.isHidden = true
        folder.setContentCompressionResistancePriority(.init(200), for: .horizontal)
        title.isBordered = false
        title.lineBreakMode = .byTruncatingMiddle
        title.target = self
        title.action = #selector(titleClicked)
        title.setAccessibilityIdentifier("NoteTitle")
        title.setContentCompressionResistancePriority(.init(250), for: .horizontal)
        for button in modes {
            button.target = self
            button.action = #selector(modeClicked(_:))
        }
        modes[0].isActive = true
        let modeGroup = NSStackView(views: modes)
        modeGroup.spacing = 2
        buildRecording()
        let group = NSStackView(views: [recording, modeGroup])
        group.spacing = 12
        group.setHuggingPriority(.required, for: .horizontal)
        buildMenu()
        for view in [folder, title, group, noteMenu, hairline] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        NSLayoutConstraint.activate([
            hairline.leadingAnchor.constraint(equalTo: leadingAnchor),
            hairline.trailingAnchor.constraint(equalTo: trailingAnchor),
            hairline.bottomAnchor.constraint(equalTo: bottomAnchor),
            hairline.heightAnchor.constraint(equalToConstant: 1),
            folder.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 20),
            folder.firstBaselineAnchor.constraint(equalTo: title.firstBaselineAnchor),
            title.centerYAnchor.constraint(equalTo: centerYAnchor),
            title.trailingAnchor.constraint(lessThanOrEqualTo: group.leadingAnchor, constant: -12),
            group.centerYAnchor.constraint(equalTo: centerYAnchor),
            noteMenu.leadingAnchor.constraint(equalTo: group.trailingAnchor, constant: 10),
            noteMenu.centerYAnchor.constraint(equalTo: centerYAnchor),
            noteMenu.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            noteMenu.widthAnchor.constraint(equalToConstant: 26),
        ])
        titleAfterFolder = title.leadingAnchor.constraint(equalTo: folder.trailingAnchor)
        titleAtEdge = title.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 20)
        titleAtEdge.isActive = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    private var titleAfterFolder: NSLayoutConstraint!
    private var titleAtEdge: NSLayoutConstraint!

    private func buildRecording() {
        recordingDot.layer?.cornerRadius = 4
        recordingDot.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([recordingDot.widthAnchor.constraint(equalToConstant: 8), recordingDot.heightAnchor.constraint(equalToConstant: 8)])
        recordingDot.setAccessibilityElement(false)
        recordingTime.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        recordingTime.textColor = .secondaryLabelColor
        stopRecording.bezelStyle = .accessoryBarAction
        stopRecording.controlSize = .small
        stopRecording.target = self
        stopRecording.action = #selector(stopClicked)
        stopRecording.setAccessibilityIdentifier("StopRecording")
        recording.orientation = .horizontal
        recording.spacing = 6
        recording.alignment = .centerY
        for view in [recordingDot, recordingTime, stopRecording] as [NSView] { recording.addArrangedSubview(view) }
        recording.setAccessibilityElement(true)
        recording.setAccessibilityRole(.group)
        recording.setAccessibilityLabel("Recording")
        recording.isHidden = true
    }

    @objc private func stopClicked() {
        onAction?(.stopRecording)
    }

    private func buildMenu() {
        noteMenu.isBordered = false
        (noteMenu.cell as? NSPopUpButtonCell)?.arrowPosition = .noArrow
        noteMenu.setAccessibilityIdentifier("NoteMenu")
        noteMenu.setAccessibilityLabel("Note actions")
        noteMenu.toolTip = "Note actions"
        // A pull-down shows its first item on the button, and that item never appears in the menu.
        noteMenu.addItem(withTitle: "")
        let face = noteMenu.itemArray.first
        face?.image = NSImage(systemSymbolName: "ellipsis.circle", accessibilityDescription: "Note actions")
        show(menu: NoteMenu.entries(NoteMenu.defaults, commands: []))
    }

    private static let builtInActions: [String: Action] = [
        "note.pin": .pin, "note.rename": .rename, "note.reveal": .reveal, "note.copyHTML": .copyHTML,
        "note.share": .share, "note.export": .export, "note.print": .print, "note.fullScreen": .fullScreen,
    ]

    private let trashItem = NSMenuItem(title: "Move to Trash", action: nil, keyEquivalent: "")
    private let helpItem = NSMenuItem(title: "Margin Help", action: nil, keyEquivalent: "")

    /// The ⋯ menu's items in Settings' order (M24.602). Enter Full Screen sits behind a separator
    /// when an item comes before it, and Move to Trash stays last behind one, as M8's menu had them.
    /// Margin Help (M39.3) is not a note action, so Settings does not list it and it has a group of its own.
    func show(menu entries: [NoteMenuEntry]) {
        guard let menu = noteMenu.menu else { return }
        while menu.items.count > 1 { menu.removeItem(at: menu.items.count - 1) }
        for entry in entries {
            let action = Self.builtInActions[entry.id] ?? .command(entry.id)
            if action == .fullScreen, menu.items.count > 1 { menu.addItem(.separator()) }
            switch action {
            case .pin: add(pinItem, action)
            case .fullScreen: add(fullScreenItem, action)
            default: add(NSMenuItem(title: entry.title, action: nil, keyEquivalent: ""), action)
            }
        }
        menu.addItem(.separator())
        add(helpItem, .help)
        menu.addItem(.separator())
        add(trashItem, .trash)
    }

    private func add(_ item: NSMenuItem, _ action: Action) {
        item.action = #selector(menuChose(_:))
        item.target = self
        item.representedObject = action
        noteMenu.menu?.addItem(item)
    }

    /// Shows `note`'s folder and title. A root note has no folder, so its title takes that place.
    func show(_ note: NoteMeta?, pinned: Bool) {
        let path = note?.folder ?? ""
        folder.stringValue = path.isEmpty ? "" : path + " / "
        folder.isHidden = path.isEmpty
        titleAtEdge.isActive = path.isEmpty
        titleAfterFolder.isActive = !path.isEmpty
        title.title = note?.title ?? ""
        title.attributedTitle = NSAttributedString(string: note?.title ?? "", attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: .semibold), .foregroundColor: NSColor.labelColor,
        ])
        pinItem.title = pinned ? "Unpin Note" : "Pin Note"
    }

    func show(expanded: Bool) {
        fullScreenItem.title = expanded ? "Exit Full Screen" : "Enter Full Screen"
    }

    func show(mode: EditorMode) {
        for button in modes { button.isActive = button.mode == mode }
    }

    @objc private func titleClicked() {
        onAction?(.rename)
    }

    @objc private func modeClicked(_ sender: ModeButton) {
        onMode?(sender.mode)
    }

    @objc private func menuChose(_ sender: NSMenuItem) {
        if let action = sender.representedObject as? Action { onAction?(action) }
    }
}
