import CoreGraphics
import Foundation

/// The page's block list for a tagged PDF (M24.592), as native lays it out (M24.593).
struct TaggedRun: Codable, Equatable, Sendable {
    var text: String
    var bold: Bool? = nil
    var italic: Bool? = nil
    var code: Bool? = nil
    var strike: Bool? = nil
    var link: String? = nil
    var lang: String? = nil
}

/// A block's computed style, in CSS pixels.
struct BlockStyle: Codable, Equatable, Sendable {
    var font: String
    var size: Double
    var weight: Int
    var italic: Bool
    var color: String
    var lineHeight: Double
    var before: Double
    var after: Double
    var align: String
}

struct TaggedCell: Codable, Equatable, Sendable {
    var header: Bool
    var runs: [TaggedRun]
}

struct TaggedListItem: Codable, Equatable, Sendable {
    var label: String
    var blocks: [TaggedBlock]
}

indirect enum TaggedBlock: Equatable, Sendable {
    /// H1 to H6 and P.
    case text(role: String, runs: [TaggedRun], style: BlockStyle, lang: String?)
    case code(text: String, language: String?, style: BlockStyle)
    case quote(blocks: [TaggedBlock], style: BlockStyle)
    case list(ordered: Bool, items: [TaggedListItem], style: BlockStyle)
    case table(caption: [TaggedRun]?, rows: [[TaggedCell]], style: BlockStyle)
    case figure(src: String, alt: String, caption: [TaggedRun]?, style: BlockStyle)
    case formula(alt: String, style: BlockStyle)
    case rule
}

extension TaggedBlock: Codable {
    private enum Key: String, CodingKey { case role, runs, style, lang, text, language, blocks, ordered, items, caption, rows, src, alt }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        let role = try c.decode(String.self, forKey: .role)
        switch role {
        case "H1", "H2", "H3", "H4", "H5", "H6", "P":
            self = .text(role: role, runs: try c.decode([TaggedRun].self, forKey: .runs), style: try c.decode(BlockStyle.self, forKey: .style), lang: try c.decodeIfPresent(String.self, forKey: .lang))
        case "Code":
            self = .code(text: try c.decode(String.self, forKey: .text), language: try c.decodeIfPresent(String.self, forKey: .language), style: try c.decode(BlockStyle.self, forKey: .style))
        case "BlockQuote":
            self = .quote(blocks: try c.decode([TaggedBlock].self, forKey: .blocks), style: try c.decode(BlockStyle.self, forKey: .style))
        case "L":
            self = .list(ordered: try c.decode(Bool.self, forKey: .ordered), items: try c.decode([TaggedListItem].self, forKey: .items), style: try c.decode(BlockStyle.self, forKey: .style))
        case "Table":
            self = .table(caption: try c.decodeIfPresent([TaggedRun].self, forKey: .caption), rows: try c.decode([[TaggedCell]].self, forKey: .rows), style: try c.decode(BlockStyle.self, forKey: .style))
        case "Figure":
            self = .figure(src: try c.decode(String.self, forKey: .src), alt: try c.decode(String.self, forKey: .alt), caption: try c.decodeIfPresent([TaggedRun].self, forKey: .caption), style: try c.decode(BlockStyle.self, forKey: .style))
        case "Formula":
            self = .formula(alt: try c.decode(String.self, forKey: .alt), style: try c.decode(BlockStyle.self, forKey: .style))
        case "Rule":
            self = .rule
        default:
            throw DecodingError.dataCorruptedError(forKey: .role, in: c, debugDescription: "unknown role \(role)")
        }
    }

    func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        switch self {
        case .text(let role, let runs, let style, let lang):
            try c.encode(role, forKey: .role); try c.encode(runs, forKey: .runs); try c.encode(style, forKey: .style); try c.encodeIfPresent(lang, forKey: .lang)
        case .code(let text, let language, let style):
            try c.encode("Code", forKey: .role); try c.encode(text, forKey: .text); try c.encodeIfPresent(language, forKey: .language); try c.encode(style, forKey: .style)
        case .quote(let blocks, let style):
            try c.encode("BlockQuote", forKey: .role); try c.encode(blocks, forKey: .blocks); try c.encode(style, forKey: .style)
        case .list(let ordered, let items, let style):
            try c.encode("L", forKey: .role); try c.encode(ordered, forKey: .ordered); try c.encode(items, forKey: .items); try c.encode(style, forKey: .style)
        case .table(let caption, let rows, let style):
            try c.encode("Table", forKey: .role); try c.encodeIfPresent(caption, forKey: .caption); try c.encode(rows, forKey: .rows); try c.encode(style, forKey: .style)
        case .figure(let src, let alt, let caption, let style):
            try c.encode("Figure", forKey: .role); try c.encode(src, forKey: .src); try c.encode(alt, forKey: .alt); try c.encodeIfPresent(caption, forKey: .caption); try c.encode(style, forKey: .style)
        case .formula(let alt, let style):
            try c.encode("Formula", forKey: .role); try c.encode(alt, forKey: .alt); try c.encode(style, forKey: .style)
        case .rule:
            try c.encode("Rule", forKey: .role)
        }
    }
}

struct TaggedDocument: Codable, Equatable, Sendable {
    var title: String
    var lang: String
    var blocks: [TaggedBlock]

    /// What in the note's own content keeps its Tagged PDF from being PDF/UA-1 (M24.597), each as a
    /// few words for the log: a title, an image or a formula with no words, and headings that start
    /// below level 1 or skip one, read in the order the PDF holds them. These are the rules of ISO
    /// 14289-1 that veraPDF checks and that the note decides. The rest are the drawing's own.
    var uaGaps: [String] {
        var images = 0
        var formulas = 0
        var levels: [Int] = []
        func blank(_ text: String) -> Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        func read(_ blocks: [TaggedBlock]) {
            for block in blocks {
                switch block {
                case .text(let role, _, _, _):
                    if role.hasPrefix("H"), let level = Int(role.dropFirst()) { levels.append(level) }
                case .figure(_, let alt, _, _):
                    if blank(alt) { images += 1 }
                case .formula(let alt, _):
                    if blank(alt) { formulas += 1 }
                case .quote(let inner, _):
                    read(inner)
                case .list(_, let items, _):
                    for item in items { read(item.blocks) }
                case .code, .table, .rule:
                    break
                }
            }
        }
        read(blocks)
        var gaps: [String] = []
        if blank(title) { gaps.append("the title is empty") }
        if images > 0 { gaps.append(images == 1 ? "1 image has no alt text" : "\(images) images have no alt text") }
        if formulas > 0 { gaps.append(formulas == 1 ? "1 formula has no alt text" : "\(formulas) formulas have no alt text") }
        if let first = levels.first, first != 1 {
            gaps.append("the first heading is level \(first), not 1")
        } else if let skip = zip(levels, levels.dropFirst()).first(where: { $1 > $0 + 1 }) {
            gaps.append("a heading skips from level \(skip.0) to \(skip.1)")
        }
        return gaps
    }
}
