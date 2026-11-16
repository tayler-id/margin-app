import AppKit

/// One stretch of the note list under a header. A search shows one section with a nil title.
struct ListSection: Equatable {
    let title: String?
    let notes: [NoteID]
}

/// The list's sections, SPEC "Panel anatomy" U5. An empty search groups the notes into Pinned,
/// Today, Yesterday, Previous 7 Days, Previous 30 Days, each earlier month of this year, then each
/// earlier year. Any text gives one unnamed section in the order `results` arrive, which is rank's
/// order. `results` arrive in list order, so each section keeps the order it is given.
func listSnapshot(_ results: [NoteMeta], query: String, pinned: Set<NoteID>, now: Date, calendar: Calendar) -> [ListSection] {
    guard !results.isEmpty else { return [] }
    guard !searches(query) else { return [ListSection(title: nil, notes: results.map(\.id))] }
    var groups: [DateGroup: [NoteID]] = [:]
    for note in results {
        let group = pinned.contains(note.id) ? .pinned : DateGroup(note.modified, now: now, calendar: calendar)
        groups[group, default: []].append(note.id)
    }
    return groups.keys.sorted().map { ListSection(title: $0.title(calendar), notes: groups[$0] ?? []) }
}

/// A date section, ordered the way the list shows them.
private enum DateGroup: Hashable, Comparable {
    case pinned, today, yesterday, previousWeek, previousMonth
    /// A month of this year, 1 to 12.
    case month(Int)
    case year(Int)

    /// Days count from the start of the note's day to the start of today, so a clock change does
    /// not move a note. A date in the future counts as today.
    init(_ modified: Date, now: Date, calendar: Calendar) {
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: modified), to: calendar.startOfDay(for: now)).day ?? 0
        switch days {
        case ...0: self = .today
        case 1: self = .yesterday
        case 2...7: self = .previousWeek
        case 8...30: self = .previousMonth
        default:
            let year = calendar.component(.year, from: modified)
            self = year == calendar.component(.year, from: now) ? .month(calendar.component(.month, from: modified)) : .year(year)
        }
    }

    private var order: (Int, Int) {
        switch self {
        case .pinned: (0, 0)
        case .today: (1, 0)
        case .yesterday: (2, 0)
        case .previousWeek: (3, 0)
        case .previousMonth: (4, 0)
        case .month(let month): (5, -month)
        case .year(let year): (6, -year)
        }
    }

    static func < (a: DateGroup, b: DateGroup) -> Bool { a.order < b.order }

    func title(_ calendar: Calendar) -> String {
        switch self {
        case .pinned: "Pinned"
        case .today: "Today"
        case .yesterday: "Yesterday"
        case .previousWeek: "Previous 7 Days"
        case .previousMonth: "Previous 30 Days"
        case .month(let month): calendar.standaloneMonthSymbols[month - 1]
        case .year(let year): String(year)
        }
    }
}

/// A section's header row: 26 points, its label in 10-point bold uppercase tracked 0.04 em in
/// `secondaryLabelColor`, 12 points in and 7 points from the bottom to its baseline (U5).
final class SectionHeaderView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("SectionHeader")
    static let height: CGFloat = 26

    let label = NSTextField(labelWithString: "")

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            label.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -12),
            label.lastBaselineAnchor.constraint(equalTo: bottomAnchor, constant: -7),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ title: String) {
        let font = NSFont.boldSystemFont(ofSize: 10)
        label.font = font
        label.attributedStringValue = NSAttributedString(string: title.localizedUppercase, attributes: [
            .font: font, .foregroundColor: NSColor.secondaryLabelColor, .kern: 0.04 * font.pointSize,
        ])
        setAccessibilityLabel(title)
        label.setAccessibilityLabel(title)
    }
}

/// A header's row: no selection surface and no hairline.
final class SectionHeaderRowView: NSTableRowView {
    override func drawSelection(in dirtyRect: NSRect) {}
}

/// Whether the field's text searches. Spaces alone do not, so they leave the list's sections as an
/// empty field does (M12-P2-4).
func searches(_ query: String) -> Bool {
    !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
}
