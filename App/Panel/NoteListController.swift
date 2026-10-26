import AppKit

/// The note list: one row per search result, separated by hairlines, in an NSTableView fed by a
/// diffable data source. Snippets load off the main thread for the rows that show.
@MainActor final class NoteListController: NSObject, NSTableViewDelegate {
    static let rowHeight: CGFloat = 54

    let scrollView = NSScrollView()
    let tableView = NSTableView()
    /// The clock the relative times read, so tests can fix it.
    var now: () -> Date = Date.init
    /// Loads a row's snippet off the main thread. Nil leaves the row without one.
    var snippet: @Sendable (NoteMeta, String) async -> Snippet? = { _, _ in nil }
    /// Called when the user selects a row.
    var onSelect: ((NoteID) -> Void)?
    /// Called with the search field's text on every keystroke.
    var onSearch: ((String) -> Void)?

    private(set) var rows: [NoteID] = []
    private var metas: [NoteID: NoteMeta] = [:]
    private var query = ""
    /// Snippets for the current query, keyed by note and the modified date they were read at.
    private var snippets: [NoteID: (modified: Date, snippet: Snippet?)] = [:]
    private var loading: Set<NoteID> = []
    private var generation = 0
    private var following = false
    private lazy var dataSource: NSTableViewDiffableDataSource<Int, NoteID> = {
        let source = NSTableViewDiffableDataSource<Int, NoteID>(tableView: tableView) { [unowned self] table, _, _, id in
            let cell = table.makeView(withIdentifier: NoteCellView.identifier, owner: nil) as? NoteCellView ?? NoteCellView()
            configure(cell, id)
            return cell
        }
        source.rowViewProvider = { _, _, _ in NoteRowView() }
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
        tableView.delegate = self
        tableView.dataSource = dataSource
        scrollView.documentView = tableView
        scrollView.drawsBackground = false
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
    }

    func show(_ results: [NoteMeta], query: String) {
        if query != self.query {
            self.query = query
            snippets.removeAll()
            loading.removeAll()
            generation += 1
        }
        metas = Dictionary(results.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        rows = results.map(\.id)
        var snapshot = NSDiffableDataSourceSnapshot<Int, NoteID>()
        snapshot.appendSections([0])
        snapshot.appendItems(rows)
        dataSource.apply(snapshot, animatingDifferences: false)
        tableView.enumerateAvailableRowViews { rowView, row in
            if let cell = (rowView as? NoteRowView)?.cell, rows.indices.contains(row) { configure(cell, rows[row]) }
        }
    }

    /// Selects the row for `id` without calling onSelect, so the list follows the open note.
    func select(_ id: NoteID?) {
        following = true
        defer { following = false }
        guard let id, let row = rows.firstIndex(of: id) else { return tableView.deselectAll(nil) }
        tableView.selectRowIndexes([row], byExtendingSelection: false)
        tableView.scrollRowToVisible(row)
    }

    @objc func searchChanged(_ sender: NSSearchField) {
        onSearch?(sender.stringValue)
    }

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard !following, rows.indices.contains(tableView.selectedRow) else { return }
        onSelect?(rows[tableView.selectedRow])
    }

    private func configure(_ cell: NoteCellView, _ id: NoteID) {
        guard let meta = metas[id] else { return }
        cell.title.stringValue = meta.title
        cell.time.stringValue = RelativeTime.format(meta.modified, now: now())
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
            if let row = rows.firstIndex(of: meta.id), let cell = tableView.view(atColumn: 0, row: row, makeIfNecessary: false) as? NoteCellView {
                configure(cell, meta.id)
            }
        }
    }
}

/// Draws a selected row as a brighter neutral surface and ends each row with a hairline.
final class NoteRowView: NSTableRowView {
    static let selectionFill = NSColor(name: "NoteRowSelection") { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(white: 1, alpha: 0.1) : NSColor(white: 0, alpha: 0.06)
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
        Self.selectionFill.setFill()
        bounds.fill()
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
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

    var isSelectedRow = false {
        didSet { title.font = .systemFont(ofSize: 13, weight: isSelectedRow ? .semibold : .regular) }
    }

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        title.font = .systemFont(ofSize: 13, weight: .regular)
        title.textColor = .labelColor
        time.font = .systemFont(ofSize: 11)
        time.textColor = .secondaryLabelColor
        time.alignment = .right
        for field in [title, detail] {
            field.lineBreakMode = .byTruncatingTail
            field.maximumNumberOfLines = 1
            field.cell?.truncatesLastVisibleLine = true
        }
        for view in [title, time, detail] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        time.setContentCompressionResistancePriority(.required, for: .horizontal)
        detail.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo: topAnchor, constant: 9),
            title.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            time.firstBaselineAnchor.constraint(equalTo: title.firstBaselineAnchor),
            time.leadingAnchor.constraint(greaterThanOrEqualTo: title.trailingAnchor, constant: 8),
            time.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            detail.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 2),
            detail.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            detail.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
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
        detail.attributedStringValue = line
    }
}
