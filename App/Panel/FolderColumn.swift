import AppKit

/// One folder in the folder column (M24.47).
struct FolderNode: Equatable, Sendable {
    let path: String
    let name: String
    var children: [FolderNode]
}

enum FolderTree {
    /// The folders as a tree, each under its parent and in the order given, which is Finder order
    /// from `AppModel.folders`. A folder whose parent is missing gets one.
    static func nodes(_ folders: [String]) -> [FolderNode] {
        var roots: [FolderNode] = []
        for folder in folders {
            insert(folder.split(separator: "/").map(String.init), into: &roots, above: "")
        }
        return roots
    }

    private static func insert(_ parts: [String], into nodes: inout [FolderNode], above: String) {
        guard let first = parts.first else { return }
        let path = above.isEmpty ? first : "\(above)/\(first)"
        let index = nodes.firstIndex { $0.path == path } ?? {
            nodes.append(FolderNode(path: path, name: first, children: []))
            return nodes.count - 1
        }()
        insert(Array(parts.dropFirst()), into: &nodes[index].children, above: path)
    }
}

/// A row of the column. The outline view keeps rows by identity, so each is an object.
private final class FolderItem: NSObject {
    /// Nil for All Notes.
    let path: String?
    let name: String
    let children: [FolderItem]

    init(path: String?, name: String, children: [FolderItem]) {
        self.path = path
        self.name = name
        self.children = children
    }

    convenience init(_ node: FolderNode) {
        self.init(path: node.path, name: node.name, children: node.children.map(FolderItem.init))
    }
}

/// Draws the chosen folder as the note list draws its chosen row, a brighter neutral surface.
private final class FolderRowView: NSTableRowView {
    override var interiorBackgroundStyle: NSView.BackgroundStyle { .normal }

    override func drawSelection(in dirtyRect: NSRect) {
        NoteRowView.selectionSurface(emphasized: isEmphasized).setFill()
        bounds.fill()
    }
}

/// The folder column left of the note list (M24.47): All Notes, then each folder that holds a
/// note under its parent. Choosing a row scopes the list as the folder menu does.
@MainActor final class FolderColumn: NSObject, NSOutlineViewDataSource, NSOutlineViewDelegate {
    static let width: CGFloat = 180
    let view = NSScrollView()
    let outline = NSOutlineView()
    var onChoose: (String?) -> Void = { _ in }

    private var all = FolderItem(path: nil, name: "All Notes", children: [])
    private var roots: [FolderItem] = []
    private var shownFolders: [String]?
    /// True while the column sets its own selection, which is not a choice.
    private var showing = false

    override init() {
        super.init()
        let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("Folder"))
        outline.addTableColumn(column)
        outline.outlineTableColumn = column
        outline.headerView = nil
        outline.backgroundColor = .clear
        outline.rowHeight = 24
        outline.indentationPerLevel = 12
        outline.focusRingType = .none
        outline.dataSource = self
        outline.delegate = self
        outline.setAccessibilityIdentifier("FolderColumn")
        outline.setAccessibilityLabel("Folders")
        view.documentView = outline
        view.drawsBackground = false
        view.hasVerticalScroller = true
        view.autohidesScrollers = true
    }

    /// Shows the folders and selects the scope, opening the folders above it. Unchanged folders keep the tree as it is.
    func show(_ folders: [String], scope: String?) {
        showing = true
        defer { showing = false }
        if folders != shownFolders {
            shownFolders = folders
            roots = FolderTree.nodes(folders).map(FolderItem.init)
            outline.reloadData()
        }
        var chosen: FolderItem = all
        if let scope {
            var level = roots
            var above = ""
            for part in scope.split(separator: "/") {
                let path = above.isEmpty ? String(part) : "\(above)/\(part)"
                guard let item = level.first(where: { $0.path == path }) else { break }
                chosen = item
                if path != scope { outline.expandItem(item) }
                level = item.children
                above = path
            }
        }
        let row = outline.row(forItem: chosen)
        if row >= 0, outline.selectedRow != row { outline.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false) }
    }

    /// The titles of the rows shown, in order.
    var shownTitles: [String] {
        (0..<outline.numberOfRows).compactMap { (outline.item(atRow: $0) as? FolderItem)?.name }
    }

    /// The chosen row's title.
    var chosenTitle: String? {
        (outline.item(atRow: outline.selectedRow) as? FolderItem)?.name
    }

    func outlineView(_ outlineView: NSOutlineView, numberOfChildrenOfItem item: Any?) -> Int {
        guard let item = item as? FolderItem else { return roots.count + 1 }
        return item.children.count
    }

    func outlineView(_ outlineView: NSOutlineView, child index: Int, ofItem item: Any?) -> Any {
        guard let item = item as? FolderItem else { return index == 0 ? all : roots[index - 1] }
        return item.children[index]
    }

    func outlineView(_ outlineView: NSOutlineView, isItemExpandable item: Any) -> Bool {
        !((item as? FolderItem)?.children.isEmpty ?? true)
    }

    func outlineView(_ outlineView: NSOutlineView, rowViewForItem item: Any) -> NSTableRowView? {
        FolderRowView()
    }

    func outlineView(_ outlineView: NSOutlineView, viewFor tableColumn: NSTableColumn?, item: Any) -> NSView? {
        guard let item = item as? FolderItem else { return nil }
        let cell = NSTableCellView()
        let label = NSTextField(labelWithString: item.name)
        label.font = .systemFont(ofSize: 13)
        label.textColor = .labelColor
        label.lineBreakMode = .byTruncatingTail
        label.translatesAutoresizingMaskIntoConstraints = false
        cell.addSubview(label)
        cell.textField = label
        NSLayoutConstraint.activate([
            label.leadingAnchor.constraint(equalTo: cell.leadingAnchor, constant: 4),
            label.trailingAnchor.constraint(equalTo: cell.trailingAnchor, constant: -4),
            label.centerYAnchor.constraint(equalTo: cell.centerYAnchor),
        ])
        return cell
    }

    func outlineViewSelectionDidChange(_ notification: Notification) {
        guard !showing, let item = outline.item(atRow: outline.selectedRow) as? FolderItem else { return }
        onChoose(item.path)
    }
}
