import Foundation

/// One button the selection popover can hold (M24.601), by its command id, and whether it shows.
struct FormatBarButton: Codable, Equatable, Sendable {
    var id: String
    var shown: Bool
}

/// Settings' Format Bar (M24.601): which buttons the selection popover shows, in which order. The
/// page draws each by its id, and each stays a palette command.
enum FormatBar {
    /// Every button the bar can hold, by command id with the name Settings shows, in the first order.
    static let catalog: [(id: String, title: String)] = [
        ("editor.bold", "Bold"), ("editor.italic", "Italic"), ("editor.strikethrough", "Strikethrough"), ("editor.inlineCode", "Code"), ("editor.link", "Link"),
        ("editor.heading1", "Heading 1"), ("editor.heading2", "Heading 2"), ("editor.heading3", "Heading 3"), ("editor.heading4", "Heading 4"), ("editor.heading5", "Heading 5"), ("editor.heading6", "Heading 6"),
        ("editor.paragraph", "Paragraph"), ("editor.bulletList", "Bullet list"), ("editor.numberedList", "Numbered list"), ("editor.taskItem", "Task item"), ("editor.fence", "Fenced code block"),
    ]

    /// The five formats the bar held before M24.601 show, and the block commands wait hidden.
    static var defaults: [FormatBarButton] {
        catalog.enumerated().map { FormatBarButton(id: $0.element.id, shown: $0.offset < 5) }
    }

    static func title(of id: String) -> String {
        catalog.first { $0.id == id }?.title ?? id
    }

    /// The button at `index` one place up or down, or the list as it was at either end.
    static func moved(_ buttons: [FormatBarButton], at index: Int, by step: Int) -> [FormatBarButton] {
        let target = index + step
        guard buttons.indices.contains(index), buttons.indices.contains(target) else { return buttons }
        var next = buttons
        next.insert(next.remove(at: index), at: target)
        return next
    }

    /// A kept list with each id Margin does not have left out, a repeated id kept once, and each
    /// button it lacks added hidden at the end, as a newer Margin may offer more.
    static func normalized(_ kept: [FormatBarButton]) -> [FormatBarButton] {
        let known = Set(catalog.map(\.id))
        var seen = Set<String>()
        let held = kept.filter { known.contains($0.id) && seen.insert($0.id).inserted }
        return held + catalog.filter { !seen.contains($0.id) }.map { FormatBarButton(id: $0.id, shown: false) }
    }
}
