import Foundation

/// What an imported document held that Markdown cannot, by kind and the places it held it (M24.10).
struct ImportLoss: Equatable, Sendable, Codable {
    enum Kind: String, Codable, CaseIterable, Sendable {
        case color, highlight, underline, raised, alignment, mergedCells, embedded, images
        /// What only Margin's own reading of a Word file can see (M24.101).
        case comments, trackedChanges, headersFooters
    }

    var kind: Kind
    var places: Int
}
