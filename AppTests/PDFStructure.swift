import CoreGraphics
import Foundation

/// A PDF's tagged structure as a test reads it back (M24.591 to M24.596): the catalog's keys, each
/// structure element with its type, language, alt text, page and marked content, each page's
/// /StructParents and annotations, and the text each marked-content id holds on its page.
struct PDFStructure {
    struct Element: Equatable {
        var type: String
        var lang: String? = nil
        var alt: String? = nil
        /// The 1-based page the element's content is on, when it names one.
        var page: Int?
        var mcids: [Int]
        var children: [Element]
    }

    var version: String
    /// The document information dictionary's Title.
    var title: String? = nil
    var catalogKeys: [String]
    var marked: Bool
    var root: Element?
    var structParents: [Int?]
    /// Each page's annotations' keys, by page.
    var annotationKeys: [[[String]]]
    /// The text inside each marked-content id, by page, and the text drawn outside any.
    var text: [[Int: String]]
    var unmarked: [String]
    /// How many images each marked-content id draws, by page, under -1 those drawn outside any.
    var images: [[Int: Int]] = []
    /// How many paths each marked-content id fills, by page, under -1 those filled outside any.
    var fills: [[Int: Int]] = []
    /// Marked-content sequences each page opened and did not close.
    var unclosed: [Int]

    static func read(_ url: URL) -> PDFStructure? {
        guard let document = CGPDFDocument(url as CFURL), let catalog = document.catalog else { return nil }
        var major: Int32 = 0
        var minor: Int32 = 0
        document.getVersion(majorVersion: &major, minorVersion: &minor)
        var pages: [CGPDFDictionaryRef] = []
        for index in 0..<document.numberOfPages {
            if let page = document.page(at: index + 1)?.dictionary { pages.append(page) }
        }
        var structure = PDFStructure(version: "\(major).\(minor)", catalogKeys: keys(catalog), marked: false, root: nil, structParents: [], annotationKeys: [], text: [], unmarked: [], unclosed: [])
        if let info = document.info { structure.title = string(info, "Title") }
        var markInfo: CGPDFDictionaryRef?
        var marked: CGPDFBoolean = 0
        if CGPDFDictionaryGetDictionary(catalog, "MarkInfo", &markInfo), let markInfo, CGPDFDictionaryGetBoolean(markInfo, "Marked", &marked) { structure.marked = marked != 0 }
        var treeRoot: CGPDFDictionaryRef?
        if CGPDFDictionaryGetDictionary(catalog, "StructTreeRoot", &treeRoot), let treeRoot {
            structure.root = kids(of: treeRoot, pages: pages).first
        }
        for page in pages {
            var parents: CGPDFInteger = 0
            structure.structParents.append(CGPDFDictionaryGetInteger(page, "StructParents", &parents) ? parents : nil)
            var annots: CGPDFArrayRef?
            var keysOfAnnots: [[String]] = []
            if CGPDFDictionaryGetArray(page, "Annots", &annots), let annots {
                for index in 0..<CGPDFArrayGetCount(annots) {
                    var annotation: CGPDFDictionaryRef?
                    if CGPDFArrayGetDictionary(annots, index, &annotation), let annotation { keysOfAnnots.append(keys(annotation)) }
                }
            }
            structure.annotationKeys.append(keysOfAnnots)
        }
        for index in 0..<pages.count {
            guard let page = document.page(at: index + 1) else { continue }
            let read = MarkedText.read(page)
            structure.text.append(read.byMCID)
            structure.unmarked.append(read.unmarked)
            structure.images.append(read.images)
            structure.fills.append(read.fills)
            structure.unclosed.append(read.open)
        }
        return structure
    }

    static func keys(_ dictionary: CGPDFDictionaryRef) -> [String] {
        var names: [String] = []
        CGPDFDictionaryApplyBlock(dictionary, { key, _, _ in
            names.append(String(cString: key))
            return true
        }, nil)
        return names.sorted()
    }

    private static func string(_ dictionary: CGPDFDictionaryRef, _ key: String) -> String? {
        var value: CGPDFStringRef?
        guard CGPDFDictionaryGetString(dictionary, key, &value), let value, let text = CGPDFStringCopyTextString(value) else { return nil }
        return text as String
    }

    /// The elements under a node's /K, which may be one element, an array, or marked-content ids.
    private static func kids(of node: CGPDFDictionaryRef, pages: [CGPDFDictionaryRef]) -> [Element] {
        var object: CGPDFObjectRef?
        guard CGPDFDictionaryGetObject(node, "K", &object), let object else { return [] }
        var items: [CGPDFObjectRef] = []
        var array: CGPDFArrayRef?
        if CGPDFObjectGetValue(object, .array, &array), let array {
            for index in 0..<CGPDFArrayGetCount(array) {
                var item: CGPDFObjectRef?
                if CGPDFArrayGetObject(array, index, &item), let item { items.append(item) }
            }
        } else {
            items = [object]
        }
        return items.compactMap { item in
            var dictionary: CGPDFDictionaryRef?
            guard CGPDFObjectGetValue(item, .dictionary, &dictionary), let dictionary else { return nil }
            return element(dictionary, pages: pages)
        }
    }

    private static func element(_ node: CGPDFDictionaryRef, pages: [CGPDFDictionaryRef]) -> Element? {
        var name: UnsafePointer<CChar>?
        guard CGPDFDictionaryGetName(node, "S", &name), let name else { return nil }
        var page: CGPDFDictionaryRef?
        let number = CGPDFDictionaryGetDictionary(node, "Pg", &page) ? pages.firstIndex { $0 == page }.map { $0 + 1 } : nil
        var mcids: [Int] = []
        var object: CGPDFObjectRef?
        if CGPDFDictionaryGetObject(node, "K", &object), let object {
            var value: CGPDFInteger = 0
            var array: CGPDFArrayRef?
            if CGPDFObjectGetValue(object, .integer, &value) {
                mcids.append(value)
            } else if CGPDFObjectGetValue(object, .array, &array), let array {
                for index in 0..<CGPDFArrayGetCount(array) where CGPDFArrayGetInteger(array, index, &value) { mcids.append(value) }
            }
        }
        return Element(type: String(cString: name), lang: string(node, "Lang"), alt: string(node, "Alt"), page: number, mcids: mcids, children: kids(of: node, pages: pages))
    }
}

/// The text a page's content stream draws inside each marked-content id, read with CGPDFScanner.
private final class MarkedText {
    var stack: [Int?] = []
    var byMCID: [Int: String] = [:]
    var unmarked = ""
    var images: [Int: Int] = [:]
    var fills: [Int: Int] = [:]
    var mcid: Int { (stack.last(where: { $0 != nil }) ?? nil) ?? -1 }

    static func read(_ page: CGPDFPage) -> (byMCID: [Int: String], unmarked: String, images: [Int: Int], fills: [Int: Int], open: Int) {
        let reader = MarkedText()
        guard let table = CGPDFOperatorTableCreate() else { return ([:], "", [:], [:], 0) }
        for fill in ["f", "f*", "F"] {
            CGPDFOperatorTableSetCallback(table, fill) { _, info in
                guard let info else { return }
                let reader = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue()
                reader.fills[reader.mcid, default: 0] += 1
            }
        }
        CGPDFOperatorTableSetCallback(table, "Do") { scanner, info in
            guard let info else { return }
            var name: UnsafePointer<CChar>?
            _ = CGPDFScannerPopName(scanner, &name)
            let reader = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue()
            reader.images[reader.mcid, default: 0] += 1
        }
        CGPDFOperatorTableSetCallback(table, "BDC") { scanner, info in
            guard let info else { return }
            let reader = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue()
            var properties: CGPDFDictionaryRef?
            var mcid: CGPDFInteger = 0
            let found = CGPDFScannerPopDictionary(scanner, &properties) && properties.map { CGPDFDictionaryGetInteger($0, "MCID", &mcid) } == true
            var tag: UnsafePointer<CChar>?
            _ = CGPDFScannerPopName(scanner, &tag)
            reader.stack.append(found ? mcid : nil)
        }
        CGPDFOperatorTableSetCallback(table, "BMC") { scanner, info in
            guard let info else { return }
            var tag: UnsafePointer<CChar>?
            _ = CGPDFScannerPopName(scanner, &tag)
            Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue().stack.append(nil)
        }
        CGPDFOperatorTableSetCallback(table, "EMC") { _, info in
            guard let info else { return }
            _ = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue().stack.popLast()
        }
        CGPDFOperatorTableSetCallback(table, "Tj") { scanner, info in
            guard let info else { return }
            var string: CGPDFStringRef?
            guard CGPDFScannerPopString(scanner, &string), let string else { return }
            Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue().add(string)
        }
        CGPDFOperatorTableSetCallback(table, "TJ") { scanner, info in
            guard let info else { return }
            var array: CGPDFArrayRef?
            guard CGPDFScannerPopArray(scanner, &array), let array else { return }
            let reader = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue()
            for index in 0..<CGPDFArrayGetCount(array) {
                var string: CGPDFStringRef?
                if CGPDFArrayGetString(array, index, &string), let string { reader.add(string) }
            }
        }
        let stream = CGPDFContentStreamCreateWithPage(page)
        let scanner = CGPDFScannerCreate(stream, table, Unmanaged.passUnretained(reader).toOpaque())
        CGPDFScannerScan(scanner)
        return (reader.byMCID, reader.unmarked, reader.images, reader.fills, reader.stack.count)
    }

    /// Text drawn with an embedded subset font comes back as glyph codes, so only its byte count is kept for those.
    func add(_ string: CGPDFStringRef) {
        let bytes = Data(bytes: CGPDFStringGetBytePtr(string)!, count: CGPDFStringGetLength(string))
        let text = String(data: bytes, encoding: .isoLatin1) ?? ""
        if let mcid = stack.last(where: { $0 != nil }) ?? nil {
            byMCID[mcid, default: ""] += text
        } else {
            unmarked += text
        }
    }
}
