import Foundation

/// What Core Graphics on macOS 26 leaves out of a tagged PDF, added as an incremental update after its
/// output, as ISO 32000-1 section 7.5.6 describes (M24.596). M24.591's probe and this box's found a
/// PDF 1.3 file with one classic cross-reference table and no object streams, a /ParentTree and an
/// /IDTree the file never writes, no /StructParents, link annotations tied to no element, and every
/// marked-content sequence tagged /P and numbered across the whole document, with containers given
/// sequences no element lists. The pass:
/// - renumbers each page's marked content from 0 under its element's own tag, and drops the
///   sequences no element lists, which hold only their children's;
/// - marks what is drawn outside any sequence, the header, footer, cover and rules, as /Artifact;
/// - writes the parent tree, each page's /StructParents and /Tabs /S;
/// - ties each link annotation to its Link element with /StructParent and an OBJR, with its words as /Contents;
/// - gives each TH a column /Scope;
/// - gives the catalog /Version /1.7, the note's /Lang and ViewerPreferences /DisplayDocTitle;
/// - gives the catalog its /Metadata, an XMP packet with the title, and with PDF/UA-1's mark when
///   the caller says the note's content allows it (M24.597).
/// It reads only what Core Graphics writes and throws on anything else.
enum PDFFixUp {
    struct Unreadable: Error, CustomStringConvertible {
        let description: String
        init(_ description: String) { self.description = description }
    }

    /// The operators that put marks on the page.
    static let painting: Set<String> = ["Tj", "TJ", "'", "\"", "Do", "f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "sh"]

    static func fixed(_ data: Data, lang: String, links: [[String]], title: String = "", claimsUA: Bool = false) throws -> Data {
        let file = try PDFFile(data)
        guard let rootNumber = file.trailer["Root"]?.referenceNumber else { throw Unreadable("the trailer names no catalog") }
        var catalog = try file.dictionary(rootNumber)
        guard let pagesNumber = catalog["Pages"]?.referenceNumber, let treeNumber = catalog["StructTreeRoot"]?.referenceNumber else { throw Unreadable("the catalog has no structure tree") }
        let pages = try file.pages(pagesNumber)
        var tree = try file.dictionary(treeNumber)
        var size = max(file.trailer["Size"]?.intValue ?? 0, (file.offsets.keys.max() ?? 0) + 1)
        func allocate() -> Int {
            size += 1
            return size - 1
        }
        var written: [Int: [UInt8]] = [:]

        // The structure elements in the tree's order, and on each page which element owns each marked-content id.
        var elements: [Int: PDFDictionary] = [:]
        var order: [Int] = []
        func walk(_ value: PDFValue?, depth: Int) throws {
            guard depth < 256 else { throw Unreadable("the structure tree is deeper than 256") }
            for item in value?.items ?? [] {
                guard let number = item.referenceNumber, elements[number] == nil else { continue }
                let element = try file.dictionary(number)
                guard element["S"] != nil else { continue }
                elements[number] = element
                order.append(number)
                try walk(element["K"], depth: depth + 1)
            }
        }
        try walk(tree["K"], depth: 0)
        var owners: [[Int: Int]] = Array(repeating: [:], count: pages.count)
        for number in order {
            guard let element = elements[number], let page = element["Pg"]?.referenceNumber, let index = pages.firstIndex(of: page) else { continue }
            for item in element["K"]?.items ?? [] {
                if let mcid = item.intValue { owners[index][mcid] = number }
            }
        }

        // Each page's content, renumbered, with its empty sequences dropped and its unmarked drawing as artifacts.
        var renumbered: [[Int: Int]] = []
        var parents: [[Int]] = []
        var contents: [Int] = []
        for (index, page) in pages.enumerated() {
            guard let stream = try file.dictionary(page)["Contents"]?.referenceNumber else { throw Unreadable("page \(index + 1) has no single content stream") }
            let rewritten = try rewrite(try file.content(stream), owners: owners[index]) { elements[$0]?["S"]?.nameValue ?? "Span" }
            renumbered.append(rewritten.renumbered)
            parents.append(rewritten.parents)
            let number = allocate()
            written[number] = try streamObject(rewritten.bytes)
            contents.append(number)
        }

        var changed: Set<Int> = []
        for number in order {
            guard var element = elements[number] else { continue }
            if let page = element["Pg"]?.referenceNumber, let index = pages.firstIndex(of: page) {
                let items = element["K"]?.items ?? []
                let mcids = items.compactMap(\.intValue)
                if !mcids.isEmpty {
                    let mapped = mcids.compactMap { renumbered[index][$0] }.map { PDFValue.number("\($0)") }
                    element["K"] = kids(mapped + items.filter { $0.intValue == nil })
                    changed.insert(number)
                }
            }
            if element["S"]?.nameValue == "TH", element["A"] == nil {
                element["A"] = .dictionary(PDFDictionary([("O", .name("Table")), ("Scope", .name("Column"))]))
                changed.insert(number)
            }
            elements[number] = element
        }

        // Each link annotation, in the order the page made them, to the page's Link elements in content order.
        var nextKey = pages.count
        var linked: [(key: Int, element: Int)] = []
        var annotations: [Int: [PDFValue]] = [:]
        for (index, page) in pages.enumerated() {
            var seen: Set<Int> = []
            let linkElements = parents[index].filter { elements[$0]?["S"]?.nameValue == "Link" && seen.insert($0).inserted }
            let listed = try file.dictionary(page)["Annots"]
            var annots = try listed?.referenceNumber.map { try file.object($0).value.items } ?? listed?.items ?? []
            var made = 0
            for (position, item) in annots.enumerated() {
                let number: Int
                var annotation: PDFDictionary
                if let reference = item.referenceNumber {
                    number = reference
                    annotation = try file.dictionary(reference)
                } else if let direct = item.dictionaryValue {
                    number = allocate()
                    annotation = direct
                } else {
                    continue
                }
                annots[position] = .reference(number, 0)
                if annotation["Subtype"]?.nameValue == "Link" {
                    guard made < linkElements.count else { throw Unreadable("page \(index + 1) has more link annotations than Link elements") }
                    let element = linkElements[made]
                    annotation["StructParent"] = .number("\(nextKey)")
                    if index < links.count, made < links[index].count { annotation["Contents"] = .text(links[index][made]) }
                    let objr = PDFValue.dictionary(PDFDictionary([("Type", .name("OBJR")), ("Obj", .reference(number, 0)), ("Pg", .reference(page, 0))]))
                    let held = elements[element]?["K"]?.items ?? []
                    elements[element]?["K"] = kids(held + [objr])
                    changed.insert(element)
                    linked.append((nextKey, element))
                    nextKey += 1
                    made += 1
                }
                written[number] = Array(PDFValue.dictionary(annotation).written.utf8)
            }
            guard made == linkElements.count else { throw Unreadable("page \(index + 1) has a Link element with no annotation") }
            annotations[index] = annots
        }

        for (index, page) in pages.enumerated() {
            var dictionary = try file.dictionary(page)
            dictionary["Contents"] = .reference(contents[index], 0)
            dictionary["StructParents"] = .number("\(index)")
            dictionary["Tabs"] = .name("S")
            if let annots = annotations[index], !annots.isEmpty { dictionary["Annots"] = .array(annots) }
            written[page] = Array(PDFValue.dictionary(dictionary).written.utf8)
        }
        for number in changed {
            if let element = elements[number] { written[number] = Array(PDFValue.dictionary(element).written.utf8) }
        }

        var nums: [PDFValue] = []
        for (index, owners) in parents.enumerated() { nums += [.number("\(index)"), .array(owners.map { .reference($0, 0) })] }
        for entry in linked { nums += [.number("\(entry.key)"), .reference(entry.element, 0)] }
        // Core Graphics names a parent tree and an ID tree it never writes, so the parent tree goes where it points.
        let missing = { (key: String) in tree[key]?.referenceNumber.flatMap { file.offsets[$0] == nil ? $0 : nil } }
        let parentTree = missing("ParentTree") ?? allocate()
        written[parentTree] = Array(PDFValue.dictionary(PDFDictionary([("Nums", .array(nums))])).written.utf8)
        tree["ParentTree"] = .reference(parentTree, 0)
        tree["ParentTreeNextKey"] = .number("\(nextKey)")
        if let idTree = missing("IDTree") {
            tree["IDTree"] = nil
            written[idTree] = Array("null".utf8)
        }
        written[treeNumber] = Array(PDFValue.dictionary(tree).written.utf8)

        catalog["Version"] = .name("1.7")
        catalog["Lang"] = .text(lang)
        var preferences = catalog["ViewerPreferences"]?.dictionaryValue ?? PDFDictionary()
        preferences["DisplayDocTitle"] = .bool(true)
        catalog["ViewerPreferences"] = .dictionary(preferences)
        let metadata = allocate()
        let packet = Array(xmp(title: title, claimsUA: claimsUA).utf8)
        // Left as it is written, with no filter, so a tool that scans a file for its XMP finds it.
        let about = PDFValue.dictionary(PDFDictionary([("Type", .name("Metadata")), ("Subtype", .name("XML")), ("Length", .number("\(packet.count)"))]))
        written[metadata] = Array("\(about.written)\nstream\n".utf8) + packet + Array("\nendstream".utf8)
        catalog["Metadata"] = .reference(metadata, 0)
        written[rootNumber] = Array(PDFValue.dictionary(catalog).written.utf8)

        return Data(update(file, written: written, size: size))
    }

    /// The XMP packet for the catalog's /Metadata (M24.597). PDF/UA-1 asks for the title as dc:title
    /// (ISO 14289-1, 7.1), and `pdfuaid:part` 1 is the file saying it meets PDF/UA-1 (clause 5), so it
    /// is written only when `claimsUA`.
    static func xmp(title: String, claimsUA: Bool) -> String {
        let safe = String(title.unicodeScalars.map { $0.value < 0x20 ? " " : Character($0) })
            .replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
        var lines = [
            "<?xpacket begin=\"\u{FEFF}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>",
            "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">",
            " <rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">",
            "  <rdf:Description rdf:about=\"\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:pdfuaid=\"http://www.aiim.org/pdfua/ns/id/\">",
        ]
        if !safe.trimmingCharacters(in: .whitespaces).isEmpty { lines.append("   <dc:title><rdf:Alt><rdf:li xml:lang=\"x-default\">\(safe)</rdf:li></rdf:Alt></dc:title>") }
        if claimsUA { lines.append("   <pdfuaid:part>1</pdfuaid:part>") }
        lines += ["  </rdf:Description>", " </rdf:RDF>", "</x:xmpmeta>", "<?xpacket end=\"w\"?>"]
        return lines.joined(separator: "\n")
    }

    /// The original bytes, then each written object, a cross-reference section for them, and a trailer whose /Prev is the original's.
    private static func update(_ file: PDFFile, written: [Int: [UInt8]], size: Int) -> [UInt8] {
        var out = file.bytes
        if out.last != 10 { out.append(10) }
        var offsets: [(number: Int, offset: Int)] = []
        for (number, body) in written.sorted(by: { $0.key < $1.key }) {
            offsets.append((number, out.count))
            out += Array("\(number) 0 obj\n".utf8) + body + Array("\nendobj\n".utf8)
        }
        let xref = out.count
        out += Array("xref\n".utf8)
        var index = 0
        while index < offsets.count {
            var end = index + 1
            while end < offsets.count, offsets[end].number == offsets[end - 1].number + 1 { end += 1 }
            out += Array("\(offsets[index].number) \(end - index)\n".utf8)
            for entry in offsets[index..<end] {
                let digits = String(entry.offset)
                out += Array((String(repeating: "0", count: max(0, 10 - digits.count)) + digits + " 00000 n \n").utf8)
            }
            index = end
        }
        var trailer = PDFDictionary([("Size", .number("\(size)"))])
        for key in ["Root", "Info", "ID"] { trailer[key] = file.trailer[key] }
        trailer["Prev"] = .number("\(file.startxref)")
        out += Array("trailer\n\(PDFValue.dictionary(trailer).written)\nstartxref\n\(xref)\n%%EOF\n".utf8)
        return out
    }

    /// A /K of one item as the item and of several as an array.
    private static func kids(_ items: [PDFValue]) -> PDFValue {
        items.count == 1 ? items[0] : .array(items)
    }

    /// A page's content with each sequence an element lists renumbered from 0 under that element's
    /// own tag, each sequence no element lists dropped with its EMC, and each run drawn outside any
    /// sequence wrapped as an /Artifact. Also gives each old id's new one, and each new id's element.
    static func rewrite(_ bytes: [UInt8], owners: [Int: Int], type: (Int) -> String) throws -> (bytes: [UInt8], renumbered: [Int: Int], parents: [Int]) {
        var out: [UInt8] = []
        var renumbered: [Int: Int] = [:]
        var parents: [Int] = []
        var kept: [Bool] = []
        var run: [PDFOperation] = []
        func copy(_ operation: PDFOperation) {
            out += bytes[operation.start..<operation.end]
            out.append(10)
        }
        func flush() {
            guard !run.isEmpty else { return }
            let paints = run.contains { painting.contains($0.name) }
            if paints { out += Array("/Artifact BMC\n".utf8) }
            run.forEach(copy)
            if paints { out += Array("EMC\n".utf8) }
            run = []
        }
        for operation in try PDFOperation.read(bytes) {
            switch operation.name {
            case "BDC", "BMC":
                if kept.isEmpty { flush() }
                if operation.name == "BDC", let old = operation.operands.last?.dictionaryValue?["MCID"]?.intValue {
                    if let owner = owners[old], renumbered[old] == nil {
                        renumbered[old] = parents.count
                        out += Array("\(PDFValue.name(type(owner)).written) << /MCID \(parents.count) >> BDC\n".utf8)
                        parents.append(owner)
                        kept.append(true)
                    } else {
                        kept.append(false)
                    }
                } else {
                    copy(operation)
                    kept.append(true)
                }
            case "EMC":
                guard let keep = kept.popLast() else { throw Unreadable("an EMC closes no sequence") }
                if keep { out += Array("EMC\n".utf8) }
            default:
                if kept.isEmpty { run.append(operation) } else { copy(operation) }
            }
        }
        flush()
        guard kept.isEmpty else { throw Unreadable("a marked-content sequence is left open") }
        return (out, renumbered, parents)
    }

    private static func streamObject(_ bytes: [UInt8]) throws -> [UInt8] {
        let compressed = try deflate(bytes)
        let dictionary = PDFValue.dictionary(PDFDictionary([("Length", .number("\(compressed.count)")), ("Filter", .name("FlateDecode"))]))
        return Array("\(dictionary.written)\nstream\n".utf8) + compressed + Array("\nendstream".utf8)
    }

    /// FlateDecode's zlib format: Foundation's zlib is the raw deflate inside it, after a two-byte header and before an Adler-32.
    static func inflate(_ bytes: [UInt8]) throws -> [UInt8] {
        guard bytes.count > 6 else { throw Unreadable("a compressed stream is too short") }
        return [UInt8](try (Data(bytes[2..<(bytes.count - 4)]) as NSData).decompressed(using: .zlib) as Data)
    }

    static func deflate(_ bytes: [UInt8]) throws -> [UInt8] {
        let raw = try (Data(bytes) as NSData).compressed(using: .zlib) as Data
        var a: UInt32 = 1
        var b: UInt32 = 0
        for byte in bytes {
            a = (a + UInt32(byte)) % 65521
            b = (b + a) % 65521
        }
        let sum = (b << 16) | a
        return [0x78, 0x9C] + [UInt8](raw) + [UInt8(sum >> 24), UInt8((sum >> 16) & 0xFF), UInt8((sum >> 8) & 0xFF), UInt8(sum & 0xFF)]
    }
}

/// A PDF object as the fix-up pass reads and writes it. A number keeps the digits it was written with.
indirect enum PDFValue: Equatable, Sendable {
    case null
    case bool(Bool)
    case number(String)
    case name(String)
    case string([UInt8])
    case array([PDFValue])
    case dictionary(PDFDictionary)
    case reference(Int, Int)

    var intValue: Int? { if case .number(let text) = self { Int(text) } else { nil } }
    var referenceNumber: Int? { if case .reference(let number, _) = self { number } else { nil } }
    var dictionaryValue: PDFDictionary? { if case .dictionary(let dictionary) = self { dictionary } else { nil } }
    var nameValue: String? { if case .name(let name) = self { name } else { nil } }
    /// An array's items, or the value alone, as a /K holds either.
    var items: [PDFValue] {
        switch self {
        case .array(let items): items
        case .null: []
        default: [self]
        }
    }

    /// A text string: PDFDocEncoding when it is printable ASCII, else UTF-16BE after its byte order mark.
    static func text(_ words: String) -> PDFValue {
        if words.utf8.allSatisfy({ (0x20...0x7E).contains($0) }) { return .string(Array(words.utf8)) }
        return .string([0xFE, 0xFF] + words.utf16.flatMap { [UInt8($0 >> 8), UInt8($0 & 0xFF)] })
    }

    var written: String {
        switch self {
        case .null: "null"
        case .bool(let on): on ? "true" : "false"
        case .number(let text): text
        case .name(let name): "/" + name.utf8.map { byte in
            (0x21...0x7E).contains(byte) && !PDFLexer.isDelimiter(byte) && byte != 0x23 ? String(UnicodeScalar(byte)) : String(format: "#%02X", byte)
        }.joined()
        case .string(let bytes): "<" + bytes.map { String(format: "%02X", $0) }.joined() + ">"
        case .array(let items): "[" + items.map(\.written).joined(separator: " ") + "]"
        case .dictionary(let dictionary): "<<" + dictionary.entries.map { " \(PDFValue.name($0.key).written) \($0.value.written)" }.joined() + " >>"
        case .reference(let number, let generation): "\(number) \(generation) R"
        }
    }
}

/// A dictionary that keeps its keys in the order they were read or added.
struct PDFDictionary: Equatable, Sendable {
    struct Entry: Equatable, Sendable {
        var key: String
        var value: PDFValue
    }

    var entries: [Entry] = []

    init(_ pairs: [(String, PDFValue)] = []) {
        entries = pairs.map { Entry(key: $0.0, value: $0.1) }
    }

    subscript(key: String) -> PDFValue? {
        get { entries.first { $0.key == key }?.value }
        set {
            if let index = entries.firstIndex(where: { $0.key == key }) {
                if let newValue { entries[index].value = newValue } else { entries.remove(at: index) }
            } else if let newValue {
                entries.append(Entry(key: key, value: newValue))
            }
        }
    }
}

/// Reads PDF objects from bytes, as ISO 32000-1 section 7.3 writes them.
struct PDFLexer {
    let bytes: [UInt8]
    var at: Int
    /// A content stream has no `R`, so a number there is never the start of a reference.
    var references = true

    static func isSpace(_ byte: UInt8) -> Bool { byte == 0 || byte == 9 || byte == 10 || byte == 12 || byte == 13 || byte == 32 }
    static func isDelimiter(_ byte: UInt8) -> Bool { [0x28, 0x29, 0x3C, 0x3E, 0x5B, 0x5D, 0x7B, 0x7D, 0x2F, 0x25].contains(byte) }

    mutating func skip() {
        while at < bytes.count {
            if Self.isSpace(bytes[at]) {
                at += 1
            } else if bytes[at] == 0x25 {
                while at < bytes.count, bytes[at] != 10, bytes[at] != 13 { at += 1 }
            } else {
                return
            }
        }
    }

    /// The run of regular bytes at the reader, empty at a delimiter.
    mutating func word() -> String {
        skip()
        let start = at
        while at < bytes.count, !Self.isSpace(bytes[at]), !Self.isDelimiter(bytes[at]) { at += 1 }
        return String(decoding: bytes[start..<at], as: UTF8.self)
    }

    mutating func value() throws -> PDFValue {
        skip()
        guard at < bytes.count else { throw PDFFixUp.Unreadable("the file ends inside an object") }
        switch bytes[at] {
        case 0x2F:
            at += 1
            return .name(name())
        case 0x28:
            return .string(try literal())
        case 0x3C where at + 1 < bytes.count && bytes[at + 1] == 0x3C:
            at += 2
            return .dictionary(try dictionary())
        case 0x3C:
            return .string(try hex())
        case 0x5B:
            at += 1
            var items: [PDFValue] = []
            while true {
                skip()
                guard at < bytes.count else { throw PDFFixUp.Unreadable("an array is not closed") }
                if bytes[at] == 0x5D {
                    at += 1
                    return .array(items)
                }
                items.append(try value())
            }
        default:
            let token = word()
            switch token {
            case "true": return .bool(true)
            case "false": return .bool(false)
            case "null": return .null
            default:
                guard !token.isEmpty, Double(token) != nil else { throw PDFFixUp.Unreadable("\(token.isEmpty ? "a stray delimiter" : token) where a value should be") }
                if references, let number = Int(token) {
                    let mark = at
                    if let generation = Int(word()), word() == "R" { return .reference(number, generation) }
                    at = mark
                }
                return .number(token)
            }
        }
    }

    private mutating func name() -> String {
        let start = at
        while at < bytes.count, !Self.isSpace(bytes[at]), !Self.isDelimiter(bytes[at]) { at += 1 }
        var decoded: [UInt8] = []
        var index = start
        while index < at {
            if bytes[index] == 0x23, index + 2 < at, let high = Self.hexValue(bytes[index + 1]), let low = Self.hexValue(bytes[index + 2]) {
                decoded.append(high << 4 | low)
                index += 3
            } else {
                decoded.append(bytes[index])
                index += 1
            }
        }
        return String(decoding: decoded, as: UTF8.self)
    }

    private static func hexValue(_ byte: UInt8) -> UInt8? {
        switch byte {
        case 0x30...0x39: byte - 0x30
        case 0x41...0x46: byte - 0x41 + 10
        case 0x61...0x66: byte - 0x61 + 10
        default: nil
        }
    }

    private mutating func literal() throws -> [UInt8] {
        at += 1
        var depth = 1
        var out: [UInt8] = []
        while at < bytes.count {
            let byte = bytes[at]
            at += 1
            switch byte {
            case 0x5C:
                guard at < bytes.count else { break }
                let next = bytes[at]
                at += 1
                switch next {
                case 0x6E: out.append(10)
                case 0x72: out.append(13)
                case 0x74: out.append(9)
                case 0x62: out.append(8)
                case 0x66: out.append(12)
                case 0x0D: if at < bytes.count, bytes[at] == 0x0A { at += 1 }
                case 0x0A: break
                case 0x30...0x37:
                    var value = Int(next - 0x30)
                    for _ in 0..<2 where at < bytes.count && (0x30...0x37).contains(bytes[at]) {
                        value = value * 8 + Int(bytes[at] - 0x30)
                        at += 1
                    }
                    out.append(UInt8(truncatingIfNeeded: value))
                default: out.append(next)
                }
            case 0x28:
                depth += 1
                out.append(byte)
            case 0x29:
                depth -= 1
                if depth == 0 { return out }
                out.append(byte)
            default:
                out.append(byte)
            }
        }
        throw PDFFixUp.Unreadable("a string is not closed")
    }

    private mutating func hex() throws -> [UInt8] {
        at += 1
        var digits: [UInt8] = []
        while at < bytes.count, bytes[at] != 0x3E {
            if let digit = Self.hexValue(bytes[at]) { digits.append(digit) }
            at += 1
        }
        guard at < bytes.count else { throw PDFFixUp.Unreadable("a hex string is not closed") }
        at += 1
        if digits.count % 2 == 1 { digits.append(0) }
        return stride(from: 0, to: digits.count, by: 2).map { digits[$0] << 4 | digits[$0 + 1] }
    }

    private mutating func dictionary() throws -> PDFDictionary {
        var dictionary = PDFDictionary()
        while true {
            skip()
            guard at + 1 < bytes.count else { throw PDFFixUp.Unreadable("a dictionary is not closed") }
            if bytes[at] == 0x3E, bytes[at + 1] == 0x3E {
                at += 2
                return dictionary
            }
            guard bytes[at] == 0x2F else { throw PDFFixUp.Unreadable("a dictionary key is not a name") }
            at += 1
            let key = name()
            dictionary[key] = try value()
        }
    }
}

/// One operator of a content stream with its operands, and where it sits in the stream's bytes.
struct PDFOperation {
    var start: Int
    var end: Int
    var name: String
    var operands: [PDFValue]

    static func read(_ bytes: [UInt8]) throws -> [PDFOperation] {
        var lexer = PDFLexer(bytes: bytes, at: 0, references: false)
        var operations: [PDFOperation] = []
        var operands: [PDFValue] = []
        var start: Int?
        while true {
            lexer.skip()
            guard lexer.at < bytes.count else { break }
            let here = lexer.at
            let byte = bytes[here]
            // A value starts with a delimiter that opens one, a digit, a sign or a point.
            if [0x2F, 0x28, 0x3C, 0x5B].contains(byte) || (0x30...0x39).contains(byte) || byte == 0x2B || byte == 0x2D || byte == 0x2E {
                start = start ?? here
                operands.append(try lexer.value())
                continue
            }
            let word = lexer.word()
            guard !word.isEmpty else { throw PDFFixUp.Unreadable("a stray delimiter in a content stream") }
            switch word {
            case "true", "false", "null":
                start = start ?? here
                operands.append(word == "null" ? .null : .bool(word == "true"))
            case "BI":
                throw PDFFixUp.Unreadable("an inline image")
            default:
                operations.append(PDFOperation(start: start ?? here, end: lexer.at, name: word, operands: operands))
                operands = []
                start = nil
            }
        }
        guard operands.isEmpty else { throw PDFFixUp.Unreadable("operands with no operator at a content stream's end") }
        return operations
    }
}

/// A PDF file Core Graphics wrote: its cross-reference tables, following /Prev, and its objects.
struct PDFFile {
    let bytes: [UInt8]
    private(set) var offsets: [Int: Int] = [:]
    private(set) var trailer = PDFDictionary()
    private(set) var startxref = 0

    init(_ data: Data) throws {
        bytes = [UInt8](data)
        let keyword = Array("startxref".utf8)
        guard let found = stride(from: bytes.count - keyword.count, through: max(0, bytes.count - 2048), by: -1).first(where: { Array(bytes[$0..<($0 + keyword.count)]) == keyword }) else { throw PDFFixUp.Unreadable("no startxref") }
        var lexer = PDFLexer(bytes: bytes, at: found + keyword.count)
        guard let start = Int(lexer.word()) else { throw PDFFixUp.Unreadable("startxref names no offset") }
        startxref = start
        var decided: Set<Int> = []
        var next: Int? = start
        var seen: Set<Int> = []
        while let section = next, section >= 0, section < bytes.count, seen.insert(section).inserted {
            var lexer = PDFLexer(bytes: bytes, at: section)
            guard lexer.word() == "xref" else { throw PDFFixUp.Unreadable("the cross-reference section is not a table") }
            while true {
                let first = lexer.word()
                if first == "trailer" { break }
                guard let from = Int(first), let count = Int(lexer.word()), count >= 0 else { throw PDFFixUp.Unreadable("a cross-reference subsection has no range") }
                for number in from..<(from + count) {
                    guard let offset = Int(lexer.word()), Int(lexer.word()) != nil else { throw PDFFixUp.Unreadable("a cross-reference entry is not two numbers") }
                    let kind = lexer.word()
                    guard decided.insert(number).inserted else { continue }
                    // Core Graphics lists its unwritten trees as in use at offset 0, which holds no object.
                    if kind == "n", offset > 0 { offsets[number] = offset }
                }
            }
            guard let dictionary = try lexer.value().dictionaryValue else { throw PDFFixUp.Unreadable("the trailer is not a dictionary") }
            if trailer.entries.isEmpty { trailer = dictionary }
            next = dictionary["Prev"]?.intValue
        }
    }

    func object(_ number: Int) throws -> (value: PDFValue, stream: [UInt8]?) {
        guard let offset = offsets[number] else { throw PDFFixUp.Unreadable("object \(number) is not in the file") }
        var lexer = PDFLexer(bytes: bytes, at: offset)
        guard lexer.word() == "\(number)", Int(lexer.word()) != nil, lexer.word() == "obj" else { throw PDFFixUp.Unreadable("object \(number) is not where its table says") }
        let value = try lexer.value()
        guard lexer.word() == "stream" else { return (value, nil) }
        if lexer.at < bytes.count, bytes[lexer.at] == 13 { lexer.at += 1 }
        if lexer.at < bytes.count, bytes[lexer.at] == 10 { lexer.at += 1 }
        let declared = value.dictionaryValue?["Length"]
        guard let length = try declared?.intValue ?? declared?.referenceNumber.flatMap({ try object($0).value.intValue }), length >= 0, lexer.at + length <= bytes.count else {
            throw PDFFixUp.Unreadable("object \(number)'s stream has no length that fits the file")
        }
        return (value, Array(bytes[lexer.at..<(lexer.at + length)]))
    }

    func dictionary(_ number: Int) throws -> PDFDictionary {
        guard let dictionary = try object(number).value.dictionaryValue else { throw PDFFixUp.Unreadable("object \(number) is not a dictionary") }
        return dictionary
    }

    /// A content stream's bytes, inflated when they are compressed.
    func content(_ number: Int) throws -> [UInt8] {
        let (value, stream) = try object(number)
        guard let stream else { throw PDFFixUp.Unreadable("object \(number) is not a stream") }
        switch value.dictionaryValue?["Filter"] {
        case nil: return stream
        case .name("FlateDecode")?, .array([.name("FlateDecode")])?: return try PDFFixUp.inflate(stream)
        default: throw PDFFixUp.Unreadable("a content stream with a filter other than FlateDecode")
        }
    }

    /// The page objects under a page tree node, in order.
    func pages(_ node: Int, depth: Int = 0) throws -> [Int] {
        guard depth < 64 else { throw PDFFixUp.Unreadable("the page tree is deeper than 64") }
        let dictionary = try dictionary(node)
        if dictionary["Type"]?.nameValue == "Page" { return [node] }
        return try (dictionary["Kids"]?.items ?? []).flatMap { kid -> [Int] in
            guard let number = kid.referenceNumber else { throw PDFFixUp.Unreadable("a page tree kid is not a reference") }
            return try pages(number, depth: depth + 1)
        }
    }
}
