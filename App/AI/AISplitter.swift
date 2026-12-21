import Foundation

/// A piece of a long text, and the blank space that followed it, which never goes to the model.
struct AIPiece: Equatable, Sendable {
    let body: String
    let gap: String
}

enum AISplitter {
    /// 1,500 words leaves the 4,096-token window room for the reply.
    static let maxWords = 1500

    /// The text in order, at headings and then paragraphs, each piece under `maxWords`, so every
    /// character comes back when the pieces join. Nil when a paragraph alone is over it, which no
    /// split can help.
    static func pieces(of text: String, maxWords: Int = maxWords) -> [AIPiece]? {
        var pieces: [AIPiece] = []
        var body = ""
        var gap = ""
        var count = 0
        for block in blocks(of: text) {
            let blockWords = words(in: block.body)
            guard blockWords <= maxWords else { return nil }
            let startsSection = block.body.hasPrefix("#")
            if !body.isEmpty, count + blockWords > maxWords || (startsSection && count > 0 && sectionsAreLong(text, maxWords)) {
                pieces.append(AIPiece(body: body, gap: gap))
                (body, gap, count) = ("", "", 0)
            }
            body += gap + block.body
            gap = block.gap
            count += blockWords
        }
        if !body.isEmpty || !gap.isEmpty { pieces.append(AIPiece(body: body, gap: gap)) }
        return pieces
    }

    /// A text that fits in one run stays whole, so only a long one breaks at every heading.
    private static func sectionsAreLong(_ text: String, _ maxWords: Int) -> Bool {
        words(in: text) > maxWords
    }

    static func words(in text: String) -> Int {
        text.split(whereSeparator: \.isWhitespace).count
    }

    /// Paragraphs and the blank run after each, which together are the whole text.
    private static func blocks(of text: String) -> [AIPiece] {
        var found: [AIPiece] = []
        var rest = Substring(text)
        while !rest.isEmpty {
            // By scalar, since Swift counts \r\n as one character and a CRLF note would never split.
            let separator = rest.firstMatch(of: /\r?\n(?:[ \t]*\r?\n)+/.matchingSemantics(.unicodeScalar))
            if let separator {
                found.append(AIPiece(body: String(rest[..<separator.range.lowerBound]), gap: String(rest[separator.range])))
                rest = rest[separator.range.upperBound...]
            } else {
                let body = rest.replacing(/\s+$/, with: "")
                found.append(AIPiece(body: String(body), gap: String(rest.dropFirst(body.count))))
                rest = ""
            }
        }
        return found
    }
}
