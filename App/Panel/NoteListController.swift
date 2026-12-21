import AppKit

/// The note list: one row per search result, separated by hairlines, in an NSTableView fed by a
/// diffable data source, and a last row that offers to create a note from the search text.
/// Snippets load off the main thread for the rows that show.
@MainActor final class NoteListController: NSObject, NSTableViewDelegate, NSMenuDelegate {
    enum Item: Hashable {
        case header(String)
        case noMatch(String)
        case note(NoteID)
        case create(String)
    }

    /// SPEC "Panel anatomy", list rows (U4).
    static let rowHeight: CGFloat = 70

    /// What Return in the search field does, which the search band shows as a hint.
    enum ReturnAction: Equatable { case open, create }

    /// Return opens the selected note, or creates one when the Create row is selected or is the only
    /// row. An empty field shows no hint.
    static func returnAction(text: String, rows: Int, createRow: Bool, selected: Int) -> ReturnAction? {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        if createRow, rows == 0 || selected == rows { return .create }
        return rows > 0 ? .open : nil
    }

    /// Called with what Return does whenever the results, the selection or the field's mode change.
    var onReturnAction: ((ReturnAction?) -> Void)?

    private func reportReturnAction() {
        guard case .search = mode else { return onReturnAction?(nil) ?? () }
        onReturnAction?(Self.returnAction(text: query, rows: rows.count, createRow: createTitle != nil, selected: selectedPosition))
    }

    /// The selected row's place among the notes, `rows.count` for the Create row, and -1 for none.
    private var selectedPosition: Int {
        switch item(atRow: tableView.selectedRow) {
        case .note(let id): rows.firstIndex(of: id) ?? -1
        case .create: rows.count
        case .header, .noMatch, nil: -1
        }
    }

    let scrollView = NSScrollView()
    let tableView = NoteTableView()
    /// The clock the relative times and the date sections read, so tests can fix it.
    var now: () -> Date = Date.init
    /// The calendar the date sections count days in.
    var calendar = Calendar.current
    /// Loads a row's snippet off the main thread. Nil leaves the row without one.
    var snippet: @Sendable (NoteMeta, String) async -> Snippet? = { _, _ in nil }
    /// Called when the user selects a row.
    var onSelect: ((NoteID) -> Void)?
    /// Called with the search field's text on every keystroke.
    var onSearch: ((String) -> Void)?
    /// Called when Enter moves focus into the selected note's editor.
    var onActivate: ((NoteID) -> Void)?
    /// Called with a title when the user creates a note from the search.
    var onCreate: ((String) -> Void)?
    /// A title and the template the new note starts from.
    var onCreateFromTemplate: ((String, String) -> Void)?
    /// Called with a note and its new title when the user renames it.
    var onRename: ((NoteID, String) -> Void)?
    /// The search field, which a double-click on a row fills with that note's title to rename.
    weak var searchField: NSSearchField?
    /// The search text the Create row offers, nil when the list has no Create row.
    private(set) var createTitle: String?
    /// What the search field is for: searching, a title for ⌘N, or a new title for ⌘R. ⌘N and ⌘R
    /// end on Enter, on Esc, or when focus leaves the field.
    private enum FieldMode {
        case search
        /// A title for a new note, and the template it starts from when the user chose one.
        case newNote(template: String?)
        /// The note being renamed, and the search text to bring back afterwards.
        case rename(NoteID, query: String)
    }

    private var mode = FieldMode.search
    private var searchPlaceholder: String?

    /// The notes in list order.
    private(set) var rows: [NoteID] = []
    /// The table's rows: section headers, notes and the Create row.
    private(set) var items: [Item] = []
    /// Notes whose rows show the pin glyph.
    var pinned: Set<NoteID> = []

    /// The folder menu above the list: All Notes, then each folder that holds a note.
    let scopeButton = NSPopUpButton(frame: .zero, pullsDown: false)
    /// Called with the chosen folder, or nil for All Notes.
    var onScope: ((String?) -> Void)?
    var onSavedSearch: ((NoteID) -> Void)?
    /// A workspace chosen in the folder menu, by its path, and Add Workspace… (M34.3).
    var onWorkspace: ((String) -> Void)?
    var onAddWorkspace: (() -> Void)?
    /// Called when the notes folder turns empty or stops being empty.
    var onEmptyFolder: ((Bool) -> Void)?
    /// "No notes", centered in the list while the folder holds none (U12).
    let noNotes = NSTextField(labelWithString: "No notes")
    /// Whether the folder was empty at the last known total.
    private var folderIsEmpty: Bool?
    /// Called when Show Notes Folder in Finder is chosen.
    var onShowFolder: (() -> Void)?
    /// Called with the note a row's context menu acts on (U8).
    var onTogglePin: ((NoteID) -> Void)?
    var onReveal: ((NoteID) -> Void)?
    var onCopyWikilink: ((NoteID) -> Void)?
    var onTrash: ((NoteID) -> Void)?
    /// The context menu a right-click on a row shows, filled for the clicked row as it opens.
    let rowMenu = NSMenu()
    /// The keys the row menu's items show, as the main menu holds them.
    var rowKeys = KeyLabels.defaults
    /// The row the open context menu acts on, which shows a faint neutral fill until it closes.
    private var menuRow: Int?

    /// Pin Note or Unpin Note, Rename…, Reveal in Finder, Copy Wikilink, then Move to Trash, each
    /// carrying the row's note. A header or the Create row gets no items, so no menu shows.
    func fillRowMenu(_ menu: NSMenu, row: Int) {
        menu.removeAllItems()
        guard let id = note(atRow: row) else { return }
        // Each item shows the key its command holds in the main menu now (M13-P2-6).
        let item = { (title: String, action: Selector, command: String?) in
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            NativeCommands.put(command.flatMap { self.rowKeys.chords[$0] }, on: item)
            item.target = self
            item.representedObject = id
            menu.addItem(item)
        }
        item(pinned.contains(id) ? "Unpin Note" : "Pin Note", #selector(pinFromMenu(_:)), "native.togglePinNote")
        item("Rename…", #selector(renameFromMenu(_:)), "native.renameNote")
        item("Reveal in Finder", #selector(revealFromMenu(_:)), "native.revealNote")
        item("Copy Wikilink", #selector(copyWikilinkFromMenu(_:)), nil)
        menu.addItem(.separator())
        item("Move to Trash", #selector(trashFromMenu(_:)), "native.trashNote")
    }

    /// A right-click on a row: the menu for that row, without the accent outline NSTableView draws
    /// around a clicked row, since no accent color touches an outline (SPEC "Visual design rules").
    private func menu(forRightClickOn row: Int) -> NSMenu? {
        fillRowMenu(rowMenu, row: row)
        guard !rowMenu.items.isEmpty else { return nil }
        markMenuRow(row)
        return rowMenu
    }

    private func markMenuRow(_ row: Int?) {
        if let old = menuRow { (tableView.rowView(atRow: old, makeIfNecessary: false) as? NoteRowView)?.isMenuTarget = false }
        menuRow = row
        if let row { (tableView.rowView(atRow: row, makeIfNecessary: false) as? NoteRowView)?.isMenuTarget = true }
    }

    func menuDidClose(_ menu: NSMenu) {
        markMenuRow(nil)
    }

    private func menuNote(_ sender: Any?) -> NoteID? {
        (sender as? NSMenuItem)?.representedObject as? NoteID
    }

    @objc private func pinFromMenu(_ sender: Any?) { menuNote(sender).map { onTogglePin?($0) } }
    @objc private func revealFromMenu(_ sender: Any?) { menuNote(sender).map { onReveal?($0) } }
    @objc private func copyWikilinkFromMenu(_ sender: Any?) { menuNote(sender).map { onCopyWikilink?($0) } }
    @objc private func trashFromMenu(_ sender: Any?) { menuNote(sender).map { onTrash?($0) } }

    @objc private func renameFromMenu(_ sender: Any?) {
        if let id = menuNote(sender), let row = tableRow(of: id) { renameRow(row) }
    }
    /// The 30-point bar over the list that holds the folder menu (U6).
    let header = NSView()
    static let headerHeight: CGFloat = 30
    let footer = ListFooter()
    private static let showFolderItem = NSUserInterfaceItemIdentifier("ShowNotesFolder")
    private static let workspaceItem = NSUserInterfaceItemIdentifier("Workspace")
    private static let addWorkspaceItem = NSUserInterfaceItemIdentifier("AddWorkspace")
    private var menuWorkspaces: [WorkspaceRow] = []
    /// The folders and subtitle the menu was built from, so an unchanged list keeps its menu.
    private var menuFolders: [String]?
    private var menuSubtitle: String?
    private var menuSearches: [SavedSearch] = []
    /// The menu item of the scope the list shows, which the menu goes back to after Show Notes Folder in Finder.
    private var scopeIndex = 0

    /// "7 notes", or "3 of 120 notes" while searching (U7). An empty folder shows nothing here,
    /// since the list says "No notes" above it.
    static func footerText(shown: Int, total: Int, searching: Bool) -> String {
        guard total > 0 else { return "" }
        let noun = { (count: Int) in count == 1 ? "note" : "notes" }
        if searching { return "\(shown.formatted()) of \(total.formatted()) \(noun(total))" }
        return "\(shown.formatted()) \(noun(shown))"
    }

    /// The header with the folder menu, the scrolling list, and the footer, which the panel lays
    /// out as the list.
    private(set) lazy var view: NSView = {
        let column = NSView()
        for view in [scopeButton, header, scrollView, footer, noNotes] { view.translatesAutoresizingMaskIntoConstraints = false }
        header.addSubview(scopeButton)
        for view in [header, scrollView, footer, noNotes] { column.addSubview(view) }
        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: column.topAnchor),
            header.leadingAnchor.constraint(equalTo: column.leadingAnchor),
            header.trailingAnchor.constraint(equalTo: column.trailingAnchor),
            header.heightAnchor.constraint(equalToConstant: Self.headerHeight),
            scopeButton.centerYAnchor.constraint(equalTo: header.centerYAnchor),
            scopeButton.leadingAnchor.constraint(equalTo: header.leadingAnchor, constant: 6),
            scopeButton.trailingAnchor.constraint(lessThanOrEqualTo: header.trailingAnchor, constant: -8),
            scrollView.topAnchor.constraint(equalTo: header.bottomAnchor),
            scrollView.leadingAnchor.constraint(equalTo: column.leadingAnchor),
            scrollView.trailingAnchor.constraint(equalTo: column.trailingAnchor),
            scrollView.bottomAnchor.constraint(equalTo: footer.topAnchor),
            footer.leadingAnchor.constraint(equalTo: column.leadingAnchor),
            footer.trailingAnchor.constraint(equalTo: column.trailingAnchor),
            footer.bottomAnchor.constraint(equalTo: column.bottomAnchor),
            noNotes.centerXAnchor.constraint(equalTo: scrollView.centerXAnchor),
            noNotes.centerYAnchor.constraint(equalTo: scrollView.centerYAnchor),
        ])
        return column
    }()

    /// All Notes, with the notes folder as its subtitle and the home folder written as ~, then each
    /// folder, then Show Notes Folder in Finder.
    func showFolders(_ folders: [String], scope: String?, root: URL?, searches: [SavedSearch] = [], search: NoteID? = nil, workspaces: [WorkspaceRow] = []) {
        let subtitle = root.map { ($0.path as NSString).abbreviatingWithTildeInPath }
        if menuFolders != folders || menuSubtitle != subtitle || menuSearches != searches || menuWorkspaces != workspaces {
            menuFolders = folders
            menuSubtitle = subtitle
            menuSearches = searches
            menuWorkspaces = workspaces
            scopeButton.removeAllItems()
            scopeButton.addItem(withTitle: "All Notes")
            scopeButton.lastItem?.subtitle = subtitle
            for folder in folders {
                scopeButton.addItem(withTitle: folder)
                scopeButton.lastItem?.representedObject = folder
            }
            if !searches.isEmpty {
                scopeButton.menu?.addItem(.separator())
                scopeButton.menu?.addItem(.sectionHeader(title: "Saved Searches"))
                // addItem(withTitle:) drops an item of the same title, and a base can share a folder's name.
                for saved in searches {
                    let item = NSMenuItem(title: saved.title, action: nil, keyEquivalent: "")
                    item.representedObject = saved.id
                    scopeButton.menu?.addItem(item)
                }
            }
            if !workspaces.isEmpty {
                scopeButton.menu?.addItem(.separator())
                scopeButton.menu?.addItem(.sectionHeader(title: "Workspaces"))
                for row in workspaces {
                    let item = NSMenuItem(title: row.name, action: nil, keyEquivalent: "")
                    item.identifier = Self.workspaceItem
                    item.representedObject = row.path
                    item.toolTip = (row.path as NSString).abbreviatingWithTildeInPath
                    if row.missing { item.subtitle = "Missing" }
                    scopeButton.menu?.addItem(item)
                }
                let add = NSMenuItem(title: "Add Workspace…", action: nil, keyEquivalent: "")
                add.identifier = Self.addWorkspaceItem
                scopeButton.menu?.addItem(add)
            }
            scopeButton.menu?.addItem(.separator())
            scopeButton.addItem(withTitle: "Show Notes Folder in Finder")
            scopeButton.lastItem?.identifier = Self.showFolderItem
        }
        let chosen = search.flatMap { id in scopeButton.itemArray.firstIndex { ($0.representedObject as? NoteID) == id } }
        scopeIndex = chosen ?? scope.flatMap { folders.firstIndex(of: $0) }.map { $0 + 1 } ?? 0
        scopeButton.selectItem(at: scopeIndex)
        checkWorkspace()
    }

    /// The pop-up checks only the item it shows, so the open workspace's check is put back after each selection.
    private func checkWorkspace() {
        let open = menuWorkspaces.first(where: \.current)?.path
        for item in scopeButton.itemArray where item.identifier == Self.workspaceItem {
            item.state = item.representedObject as? String == open ? .on : .off
        }
    }

    @objc func scopeChosen(_ sender: NSPopUpButton) {
        let chosen = sender.selectedItem
        if chosen?.identifier == Self.workspaceItem || chosen?.identifier == Self.addWorkspaceItem {
            sender.selectItem(at: scopeIndex)
            checkWorkspace()
            if let path = chosen?.representedObject as? String { onWorkspace?(path) } else { onAddWorkspace?() }
            return
        }
        if sender.selectedItem?.identifier == Self.showFolderItem {
            sender.selectItem(at: scopeIndex)
            onShowFolder?()
            return
        }
        if let saved = sender.selectedItem?.representedObject as? NoteID {
            onSavedSearch?(saved)
            return
        }
        onScope?(sender.selectedItem?.representedObject as? String)
    }

    /// The note on the selected row, nil when no note row is selected.
    var selectedNote: NoteID? { note(atRow: tableView.selectedRow) }

    func item(atRow row: Int) -> Item? {
        items.indices.contains(row) ? items[row] : nil
    }

    func note(atRow row: Int) -> NoteID? {
        if case .note(let id) = item(atRow: row) { id } else { nil }
    }

    /// The table row that shows `id`.
    func tableRow(of id: NoteID) -> Int? {
        items.firstIndex(of: .note(id))
    }
    private var metas: [NoteID: NoteMeta] = [:]
    private var query = ""
    /// Snippets for the current query, keyed by note and the modified date they were read at.
    private var snippets: [NoteID: (modified: Date, snippet: Snippet?)] = [:]
    private var loading: Set<NoteID> = []
    private var generation = 0
    private var following = false
    /// The note `follow` highlighted, which is selected but not open.
    private var highlighted: NoteID?
    private lazy var dataSource: NSTableViewDiffableDataSource<Int, Item> = {
        let source = NSTableViewDiffableDataSource<Int, Item>(tableView: tableView) { [unowned self] table, _, _, item in
            switch item {
            case .header(let title):
                let header = table.makeView(withIdentifier: SectionHeaderView.identifier, owner: nil) as? SectionHeaderView ?? SectionHeaderView()
                header.show(title)
                return header
            case .noMatch(let words):
                let message = table.makeView(withIdentifier: NoMatchView.identifier, owner: nil) as? NoMatchView ?? NoMatchView()
                message.label.stringValue = words
                return message
            case .note(let id):
                let cell = table.makeView(withIdentifier: NoteCellView.identifier, owner: nil) as? NoteCellView ?? NoteCellView()
                configure(cell, id)
                return cell
            case .create(let title):
                let cell = table.makeView(withIdentifier: CreateCellView.identifier, owner: nil) as? CreateCellView ?? CreateCellView()
                cell.show(title)
                return cell
            }
        }
        source.rowViewProvider = { _, _, identifier in
            let item = identifier as? Item
            let row: NSTableRowView = switch item {
            case .header, .noMatch: SectionHeaderRowView()
            default: NoteRowView()
            }
            if let item { row.setAccessibilityIdentifier(Self.rowIdentifier(item)) }
            return row
        }
        return source
    }()

    override init() {
        super.init()
        let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("note"))
        column.resizingMask = .autoresizingMask
        tableView.addTableColumn(column)
        tableView.headerView = nil
        tableView.style = .plain
        tableView.rowHeight = Self.rowHeight
        tableView.intercellSpacing = .zero
        tableView.backgroundColor = .clear
        tableView.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        tableView.setAccessibilityIdentifier("NoteList")
        tableView.setAccessibilityLabel("Notes")
        tableView.delegate = self
        tableView.target = self
        tableView.doubleAction = #selector(renameClicked(_:))
        noNotes.font = .systemFont(ofSize: 12)
        noNotes.textColor = .tertiaryLabelColor
        noNotes.isHidden = true
        tableView.action = #selector(rowClicked(_:))
        tableView.allowsTypeSelect = false
        tableView.menuForRow = { [unowned self] row in menu(forRightClickOn: row) }
        tableView.onType = { [unowned self] text in typeInSearch(text) }
        rowMenu.delegate = self
        scopeButton.font = .systemFont(ofSize: 13, weight: .semibold)
        scopeButton.isBordered = false
        scopeButton.target = self
        scopeButton.action = #selector(scopeChosen(_:))
        scopeButton.setAccessibilityIdentifier("FolderScope")
        scopeButton.setAccessibilityLabel("Folder")
        scopeButton.addItem(withTitle: "All Notes")
        tableView.dataSource = dataSource
        scrollView.documentView = tableView
        scrollView.drawsBackground = false
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
    }

    /// `total` is how many notes the scope holds, nil while the folder is still being read, which
    /// says nothing about whether it is empty.
    func show(_ results: [NoteMeta], query: String, total: Int? = nil, problem: String? = nil) {
        if query != self.query {
            self.query = query
            snippets.removeAll()
            loading.removeAll()
            generation += 1
        }
        metas = Dictionary(results.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let sections = listSnapshot(results, query: query, pinned: pinned, now: now(), calendar: calendar)
        rows = sections.flatMap(\.notes)
        let typed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        // APFS ignores case by default, so a title that differs only in case is already taken.
        let taken = results.contains { $0.title.compare(typed, options: .caseInsensitive) == .orderedSame }
        createTitle = typed.isEmpty || taken ? nil : typed
        footer.count.stringValue = Self.footerText(shown: rows.count, total: total ?? rows.count, searching: searches(query))
        var snapshot = NSDiffableDataSourceSnapshot<Int, Item>()
        snapshot.appendSections([0])
        items = sections.flatMap { section in (section.title.map { [Item.header($0)] } ?? []) + section.notes.map(Item.note) }
            + (createTitle.map { (rows.isEmpty ? [.noMatch(problem ?? "No notes match")] : []) + [Item.create($0)] } ?? [])
        noNotes.isHidden = !(total == 0 && query.isEmpty)
        snapshot.appendItems(items)
        dataSource.apply(snapshot, animatingDifferences: false)
        tableView.enumerateAvailableRowViews { rowView, row in
            if let cell = (rowView as? NoteRowView)?.cell, let id = note(atRow: row) { configure(cell, id) }
        }
        reportReturnAction()
        if let total, (total == 0) != folderIsEmpty {
            folderIsEmpty = total == 0
            onEmptyFolder?(total == 0)
        }
    }

    /// The list shows the open note. While searching, when that note is not in the results, the
    /// first row is highlighted without opening it, so the row Return acts on shows.
    func follow(_ id: NoteID?) {
        select(id)
        highlighted = nil
        guard tableView.selectedRow < 0, !query.isEmpty, let row = selectableRows.first else { return }
        following = true
        defer { following = false }
        tableView.selectRowIndexes([row], byExtendingSelection: false)
        highlighted = note(atRow: row)
    }

    @objc func rowClicked(_ sender: Any?) {
        clicked(row: tableView.clickedRow)
    }

    /// A click on the highlighted row changes no selection, so it opens the note here.
    func clicked(row: Int) {
        guard let id = note(atRow: row), id == highlighted else { return }
        highlighted = nil
        onSelect?(id)
    }

    /// Selects the row for `id` without calling onSelect, so the list follows the open note.
    func select(_ id: NoteID?) {
        following = true
        defer { following = false }
        guard let id, let row = tableRow(of: id) else { return tableView.deselectAll(nil) }
        tableView.selectRowIndexes([row], byExtendingSelection: false)
        reveal(row)
    }

    /// Scrolls `row` into view with the section header above it. The list has no height until the
    /// panel first opens, and scrolling then would leave the top of the list out of view.
    private func reveal(_ row: Int) {
        guard tableView.visibleRect.height > 0 else { return }
        tableView.scrollRowToVisible(row)
        if case .header = item(atRow: row - 1) { tableView.scrollRowToVisible(row - 1) }
    }

    @objc func searchChanged(_ sender: NSSearchField) {
        if case .rename = mode { return }
        onSearch?(sender.stringValue)
    }

    func tableViewSelectionDidChange(_ notification: Notification) {
        reportReturnAction()
        if !following { highlighted = nil }
        guard !following, let id = selectedNote else { return }
        onSelect?(id)
    }

    func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
        switch item(atRow: row) {
        case .header, .noMatch: SectionHeaderView.height
        default: Self.rowHeight
        }
    }

    func tableView(_ tableView: NSTableView, shouldSelectRow row: Int) -> Bool {
        isSelectable(row)
    }

    private func isSelectable(_ row: Int) -> Bool {
        switch item(atRow: row) {
        case .note, .create: true
        case .header, .noMatch, nil: false
        }
    }

    /// Each row's kind. An identifier on NSTableRowView never reaches XCUITest, so the UI tests
    /// find a note row by its NoteRowTitle field.
    static func rowIdentifier(_ item: Item) -> String {
        switch item {
        case .header: "SectionHeader"
        case .noMatch: "NoMatch"
        case .note: "NoteRow"
        case .create: "CreateRow"
        }
    }

    private func configure(_ cell: NoteCellView, _ id: NoteID) {
        guard let meta = metas[id] else { return }
        cell.title.stringValue = meta.title
        cell.time.stringValue = RelativeTime.format(meta.modified, now: now())
        cell.pin.isHidden = !pinned.contains(id)
        cell.lock.isHidden = !id.isEncrypted
        if let loaded = snippets[id], loaded.modified == meta.modified {
            cell.showDetail(folder: meta.folder, snippet: loaded.snippet)
        } else {
            cell.showDetail(folder: meta.folder, snippet: nil)
            load(meta)
        }
    }

    private func load(_ meta: NoteMeta) {
        guard loading.insert(meta.id).inserted else { return }
        let (query, generation, snippet) = (self.query, self.generation, self.snippet)
        Task { [weak self] in
            let found = await snippet(meta, query)
            guard let self, self.generation == generation else { return }
            loading.remove(meta.id)
            snippets[meta.id] = (meta.modified, found)
            if let row = tableRow(of: meta.id), let cell = tableView.view(atColumn: 0, row: row, makeIfNecessary: false) as? NoteCellView {
                configure(cell, meta.id)
            }
        }
    }
}

/// The search field's keys: ↑ and ↓ move the list selection, Enter acts on the selected row,
/// and Esc clears the search, and never closes the window (M40.1).
extension NoteListController: NSSearchFieldDelegate {
    /// The keys the search field handles, as the command table lists them. The switch below handles each.
    static let fieldShortcuts: [(selector: Selector, command: NativeCommand)] = [
        (#selector(NSResponder.moveDown(_:)), fieldCommand("next", "Select the next note", "ArrowDown")),
        (#selector(NSResponder.moveUp(_:)), fieldCommand("previous", "Select the previous note", "ArrowUp")),
        (#selector(NSResponder.insertNewline(_:)), fieldCommand("open", "Open the note, or create one", "Enter")),
        (#selector(NSResponder.cancelOperation(_:)), fieldCommand("clear", "Clear the search", "Escape")),
    ]

    private static func fieldCommand(_ name: String, _ title: String, _ key: String) -> NativeCommand {
        NativeCommand(id: "search.\(name)", title: title, place: .search, group: "Search field", defaultKeys: [KeyChord(key: key, mods: [])], fixed: true)
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        switch selector {
        case #selector(NSResponder.moveDown(_:)): moveSelection(by: 1)
        case #selector(NSResponder.moveUp(_:)): moveSelection(by: -1)
        case #selector(NSResponder.insertNewline(_:)):
            guard let field = control as? NSTextField else { return false }
            let typed = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            switch mode {
            case .search:
                activateSelection()
            case .newNote(let template):
                endFieldMode(in: field)
                // With no title, a note from a template takes the template's name.
                if let template { onCreateFromTemplate?(typed.isEmpty ? template : typed, template) } else { onCreate?(typed) }
            case .rename(let id, _):
                endFieldMode(in: field)
                if !typed.isEmpty { onRename?(id, typed) }
            }
        case #selector(NSResponder.cancelOperation(_:)):
            guard let field = control as? NSTextField else { return false }
            switch mode {
            case .newNote:
                endFieldMode(in: field)
                field.stringValue = ""
                onSearch?("")
            case .rename:
                endFieldMode(in: field)
            case .search:
                // Esc on an empty field does nothing more, since the window closes only with its X or ⌘W (M40.1).
                if !field.stringValue.isEmpty {
                    field.stringValue = ""
                    onSearch?("")
                }
            }
        default: return false
        }
        return true
    }

    /// ⌘N: empties the search field and asks for a title. Enter then creates a note with the typed
    /// title, even when a note already has it, and the field goes back to searching. With a
    /// template, the field names it, and the note starts from it.
    func beginNewNote(in field: NSSearchField, template: String? = nil) {
        enterFieldMode(.newNote(template: template), in: field, placeholder: template.map { "Title for new \($0)" } ?? "Title for new note", text: "")
        onSearch?("")
    }

    /// ⌘R: the selected note's title goes into the search field to edit. The list stops searching
    /// until Enter renames the note, or Esc or focus leaving the field brings the search back.
    func beginRename(in field: NSSearchField) {
        if let id = selectedNote, let meta = metas[id] { beginRename(meta, in: field) }
    }

    /// `meta`'s title goes into the search field to edit, whichever row is selected.
    func beginRename(_ meta: NoteMeta, in field: NSSearchField) {
        let query: String
        switch mode {
        case .search: query = field.stringValue
        case .newNote: query = ""
        case .rename(_, let kept): query = kept
        }
        enterFieldMode(.rename(meta.id, query: query), in: field, placeholder: "New title for \"\(meta.title)\"", text: meta.title)
    }

    /// Type Travel (U9): a key typed in the list goes to the end of the search field.
    private func typeInSearch(_ text: String) -> Bool {
        guard let field = searchField, field.window?.makeFirstResponder(field) == true, let editor = field.currentEditor() as? NSTextView else { return false }
        editor.setSelectedRange(NSRange(location: (editor.string as NSString).length, length: 0))
        editor.insertText(text, replacementRange: editor.selectedRange())
        return true
    }

    /// A double-click on a row renames that note.
    @objc func renameClicked(_ sender: Any?) {
        renameRow(tableView.clickedRow)
    }

    func renameRow(_ row: Int) {
        guard note(atRow: row) != nil, let field = searchField else { return }
        if tableView.selectedRow != row { tableView.selectRowIndexes([row], byExtendingSelection: false) }
        beginRename(in: field)
        field.window?.makeFirstResponder(field)
        field.currentEditor()?.selectAll(nil)
    }

    /// Focus leaving the search field ends ⌘N and ⌘R. Making the field first responder again also
    /// ends its editing and starts it anew, so the mode ends only if the field is still not
    /// editing once the current event is done.
    func controlTextDidEndEditing(_ obj: Notification) {
        if case .search = mode { return }
        guard let field = obj.object as? NSTextField else { return }
        DispatchQueue.main.async { [weak self, weak field] in
            guard let self, let field, field.currentEditor() == nil else { return }
            endFieldMode(in: field)
        }
    }

    /// Setting the text can end the field's editing, which reads the mode, so the text goes in first.
    private func enterFieldMode(_ next: FieldMode, in field: NSSearchField, placeholder: String, text: String) {
        if case .search = mode { searchPlaceholder = field.placeholderString }
        field.stringValue = text
        mode = next
        field.placeholderString = placeholder
        reportReturnAction()
    }

    private func endFieldMode(in field: NSTextField) {
        let ending = mode
        if case .search = ending { return }
        mode = .search
        field.placeholderString = searchPlaceholder
        if case .rename(_, let query) = ending { field.stringValue = query }
        reportReturnAction()
    }

    /// ⌘Enter: a note titled with the search text, even when other notes match.
    func createFromSearch(_ text: String) {
        let title = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !title.isEmpty { onCreate?(title) }
    }

    /// The rows a selection can land on, which leaves out section headers.
    private var selectableRows: [Int] {
        items.indices.filter(isSelectable)
    }

    private func moveSelection(by step: Int) {
        let selectable = selectableRows
        guard !selectable.isEmpty else { return }
        let current = tableView.selectedRow
        let next = selectable.firstIndex(of: current).map { selectable[min(max($0 + step, 0), selectable.count - 1)] } ?? selectable[0]
        guard next != current else { return }
        tableView.selectRowIndexes([next], byExtendingSelection: false)
        reveal(next)
    }

    /// Enter with nothing selected acts on the first row.
    private func activateSelection() {
        let row = tableView.selectedRow >= 0 ? tableView.selectedRow : selectableRows.first ?? -1
        switch item(atRow: row) {
        case .note(let id): onActivate?(id)
        case .create(let title): onCreate?(title)
        case .header, .noMatch, nil: break
        }
    }
}

/// The note list's table. A right-click asks `menuForRow` for the clicked row's menu, and never
/// reaches NSTableView's own handling, which outlines the clicked row in the accent color.
final class NoteTableView: NSTableView {
    var menuForRow: ((Int) -> NSMenu?)?
    /// Called with a printable key typed in the list. False leaves it with the table.
    var onType: ((String) -> Bool)?

    /// The text a key types, nil for a shortcut, a space, a control character or a function key,
    /// which AppKit sends in the private use range from U+F700.
    static func typedText(_ characters: String, modifiers: NSEvent.ModifierFlags) -> String? {
        guard modifiers.isDisjoint(with: [.command, .control]), let scalar = characters.unicodeScalars.first else { return nil }
        let functionKey = (0xF700...0xF8FF).contains(Int(scalar.value))
        return functionKey || scalar == " " || CharacterSet.controlCharacters.contains(scalar) ? nil : characters
    }

    override func keyDown(with event: NSEvent) {
        if let text = Self.typedText(event.characters ?? "", modifiers: event.modifierFlags), onType?(text) == true { return }
        super.keyDown(with: event)
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        menuForRow?(row(at: convert(event.locationInWindow, from: nil)))
    }
}

/// Draws a selected row as a brighter neutral surface and ends each row with a hairline.
final class NoteRowView: NSTableRowView {
    static let selectionFill = NSColor(name: "NoteRowSelection") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.1) : NSColor(white: 0, alpha: 0.06)
    }
    /// The selected row while the list holds focus (U9).
    static let focusedSelectionFill = NSColor(name: "NoteRowFocusedSelection") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.16) : NSColor(white: 0, alpha: 0.1)
    }

    /// AppKit sets `isEmphasized` while the table is first responder in the key window.
    static func selectionSurface(emphasized: Bool) -> NSColor {
        emphasized ? focusedSelectionFill : selectionFill
    }

    /// The row a context menu is open on: half the selection's neutral fill.
    static let menuTargetFill = NSColor(name: "NoteRowMenuTarget") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.05) : NSColor(white: 0, alpha: 0.03)
    }

    var isMenuTarget = false {
        didSet { if isMenuTarget != oldValue { needsDisplay = true } }
    }

    override var isSelected: Bool {
        didSet { cell?.isSelectedRow = isSelected }
    }

    /// The row's cell, once the table has added it. view(atColumn:) raises before that.
    var cell: NoteCellView? {
        numberOfColumns > 0 ? view(atColumn: 0) as? NoteCellView : nil
    }

    /// Keeps cell text in its own colors on a selected row instead of switching to white.
    override var interiorBackgroundStyle: NSView.BackgroundStyle { .normal }

    override func didAddSubview(_ subview: NSView) {
        super.didAddSubview(subview)
        (subview as? NoteCellView)?.isSelectedRow = isSelected
    }

    override func drawSelection(in dirtyRect: NSRect) {
        Self.selectionSurface(emphasized: isEmphasized).setFill()
        bounds.fill()
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        if isMenuTarget, !isSelected {
            Self.menuTargetFill.setFill()
            bounds.fill()
        }
        let thickness = 1 / (window?.backingScaleFactor ?? 2)
        NSColor.separatorColor.setFill()
        NSRect(x: 12, y: isFlipped ? bounds.maxY - thickness : 0, width: bounds.width - 12, height: thickness).fill()
    }
}

/// Title and relative time on the first line, then the folder and the snippet.
final class NoteCellView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("NoteCell")

    let title = NSTextField(labelWithString: "")
    let time = NSTextField(labelWithString: "")
    let detail = NSTextField(labelWithString: "")
    /// A 9-point pin.fill in tertiaryLabelColor before the time on a pinned row (U5).
    let pin = NSImageView()
    /// The same glyph as the pin, lock.fill, on an encrypted note's row, between the pin and the time (M42.31).
    let lock = NSImageView()
    /// The pin and the lock, where a hidden one takes no room.
    private let glyphs = NSStackView()

    var isSelectedRow = false {
        didSet { title.font = .systemFont(ofSize: 13, weight: isSelectedRow ? .semibold : .medium) }
    }
    /// Two lines on a 15-point pitch, cut with an ellipsis at the end of the second.
    private static let detailStyle: NSParagraphStyle = {
        let style = NSMutableParagraphStyle()
        style.minimumLineHeight = 15
        style.maximumLineHeight = 15
        style.lineBreakMode = .byWordWrapping
        return style
    }()

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        title.setAccessibilityIdentifier("NoteRowTitle")
        title.font = .systemFont(ofSize: 13, weight: .medium)
        title.textColor = .labelColor
        time.font = .systemFont(ofSize: 11)
        time.textColor = .secondaryLabelColor
        time.alignment = .right
        pin.image = NSImage(systemSymbolName: "pin.fill", accessibilityDescription: "Pinned")
        pin.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 9, weight: .regular)
        pin.contentTintColor = .tertiaryLabelColor
        pin.isHidden = true
        lock.image = NSImage(systemSymbolName: "lock.fill", accessibilityDescription: "Encrypted")
        lock.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 9, weight: .regular)
        lock.contentTintColor = .tertiaryLabelColor
        lock.isHidden = true
        glyphs.orientation = .horizontal
        glyphs.spacing = 3
        glyphs.addArrangedSubview(pin)
        glyphs.addArrangedSubview(lock)
        title.lineBreakMode = .byTruncatingTail
        title.maximumNumberOfLines = 1
        title.cell?.truncatesLastVisibleLine = true
        detail.cell?.wraps = true
        detail.maximumNumberOfLines = 2
        detail.cell?.truncatesLastVisibleLine = true
        for view in [title, time, detail, glyphs] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        time.setContentCompressionResistancePriority(.required, for: .horizontal)
        detail.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo: topAnchor, constant: 10),
            title.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            time.firstBaselineAnchor.constraint(equalTo: title.firstBaselineAnchor),
            time.leadingAnchor.constraint(greaterThanOrEqualTo: title.trailingAnchor, constant: 8),
            glyphs.trailingAnchor.constraint(equalTo: time.leadingAnchor, constant: -4),
            glyphs.centerYAnchor.constraint(equalTo: time.centerYAnchor),
            time.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            detail.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 3),
            detail.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            detail.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            detail.heightAnchor.constraint(equalToConstant: 30),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    /// The folder in tertiary text, then the snippet with the matched words heavier.
    func showDetail(folder: String, snippet: Snippet?) {
        let line = NSMutableAttributedString()
        if !folder.isEmpty {
            line.append(NSAttributedString(string: folder, attributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.tertiaryLabelColor]))
        }
        if let snippet {
            if line.length > 0 {
                line.append(NSAttributedString(string: " · ", attributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.tertiaryLabelColor]))
            }
            let start = line.length
            line.append(NSAttributedString(string: snippet.text, attributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.secondaryLabelColor]))
            for range in snippet.highlights {
                line.addAttributes([.font: NSFont.systemFont(ofSize: 12, weight: .semibold), .foregroundColor: NSColor.labelColor], range: NSRange(location: start + range.location, length: range.length))
            }
        }
        line.addAttribute(.paragraphStyle, value: Self.detailStyle, range: NSRange(location: 0, length: line.length))
        detail.attributedStringValue = line
    }
}
