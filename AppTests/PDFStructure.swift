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
        /// The /Scope of the element's table attributes.
        var scope: String? = nil
        /// How many annotations the element holds through an OBJR in its /K.
        var objects: Int = 0
    }

    struct Annotation: Equatable {
        var structParent: Int?
        var contents: String?
    }

    var version: String
    /// The document information dictionary's Title.
    var title: String? = nil
    var catalogKeys: [String]
    /// The catalog's /Version, /Lang and ViewerPreferences' DisplayDocTitle.
    var catalogVersion: String? = nil
    var lang: String? = nil
    var displayDocTitle: Bool? = nil
    /// The catalog's /Metadata stream: its dictionary's keys, its /Type and /Subtype as `Metadata/XML`, and its bytes as text.
    var metadataKeys: [String] = []
    var metadataType: String? = nil
    var metadata: String? = nil
    var marked: Bool
    var root: Element?
    /// The structure tree root's keys, and its ParentTreeNextKey.
    var treeKeys: [String] = []
    var nextKey: Int? = nil
    /// The parent tree by key: each entry's element types, nil for a null entry.
    var parentTree: [Int: [String?]] = [:]
    var structParents: [Int?]
    var tabs: [String?] = []
    /// Each page's annotations' keys, by page.
    var annotationKeys: [[[String]]]
    var annotations: [[Annotation]] = []
    /// The text inside each marked-content id, by page, and the text drawn outside any.
    var text: [[Int: String]]
    var unmarked: [String]
    /// The text drawn inside Artifact sequences, by page.
    var artifacts: [String] = []
    /// Each page's marked-content sequences in order, a BDC with an id as `Tag:id` and any other as its tag.
    var sequences: [[String]] = []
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
        structure.catalogVersion = name(catalog, "Version")
        structure.lang = string(catalog, "Lang")
        var preferences: CGPDFDictionaryRef?
        var shown: CGPDFBoolean = 0
        if CGPDFDictionaryGetDictionary(catalog, "ViewerPreferences", &preferences), let preferences, CGPDFDictionaryGetBoolean(preferences, "DisplayDocTitle", &shown) { structure.displayDocTitle = shown != 0 }
        var metadata: CGPDFStreamRef?
        if CGPDFDictionaryGetStream(catalog, "Metadata", &metadata), let metadata {
            if let dictionary = CGPDFStreamGetDictionary(metadata) {
                structure.metadataKeys = keys(dictionary)
                structure.metadataType = [name(dictionary, "Type"), name(dictionary, "Subtype")].map { $0 ?? "none" }.joined(separator: "/")
            }
            var format = CGPDFDataFormat.raw
            if let data = CGPDFStreamCopyData(metadata, &format) { structure.metadata = String(decoding: data as Data, as: UTF8.self) }
        }
        var markInfo: CGPDFDictionaryRef?
        var marked: CGPDFBoolean = 0
        if CGPDFDictionaryGetDictionary(catalog, "MarkInfo", &markInfo), let markInfo, CGPDFDictionaryGetBoolean(markInfo, "Marked", &marked) { structure.marked = marked != 0 }
        var treeRoot: CGPDFDictionaryRef?
        if CGPDFDictionaryGetDictionary(catalog, "StructTreeRoot", &treeRoot), let treeRoot {
            structure.root = kids(of: treeRoot, pages: pages).first
            structure.treeKeys = keys(treeRoot)
            var next: CGPDFInteger = 0
            if CGPDFDictionaryGetInteger(treeRoot, "ParentTreeNextKey", &next) { structure.nextKey = next }
            var parentTree: CGPDFDictionaryRef?
            if CGPDFDictionaryGetDictionary(treeRoot, "ParentTree", &parentTree), let parentTree { structure.parentTree = numbers(parentTree) }
        }
        for page in pages {
            var parents: CGPDFInteger = 0
            structure.structParents.append(CGPDFDictionaryGetInteger(page, "StructParents", &parents) ? parents : nil)
            structure.tabs.append(name(page, "Tabs"))
            var annots: CGPDFArrayRef?
            var keysOfAnnots: [[String]] = []
            var values: [Annotation] = []
            if CGPDFDictionaryGetArray(page, "Annots", &annots), let annots {
                for index in 0..<CGPDFArrayGetCount(annots) {
                    var annotation: CGPDFDictionaryRef?
                    guard CGPDFArrayGetDictionary(annots, index, &annotation), let annotation else { continue }
                    keysOfAnnots.append(keys(annotation))
                    var parent: CGPDFInteger = 0
                    values.append(Annotation(structParent: CGPDFDictionaryGetInteger(annotation, "StructParent", &parent) ? parent : nil, contents: string(annotation, "Contents")))
                }
            }
            structure.annotationKeys.append(keysOfAnnots)
            structure.annotations.append(values)
        }
        for index in 0..<pages.count {
            guard let page = document.page(at: index + 1) else { continue }
            let read = MarkedText.read(page)
            structure.text.append(read.byMCID)
            structure.unmarked.append(read.unmarked)
            structure.artifacts.append(read.artifacts)
            structure.sequences.append(read.sequences)
            structure.images.append(read.images)
            structure.fills.append(read.fills)
            structure.unclosed.append(read.stack.count)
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

    private static func name(_ dictionary: CGPDFDictionaryRef, _ key: String) -> String? {
        var value: UnsafePointer<CChar>?
        guard CGPDFDictionaryGetName(dictionary, key, &value), let value else { return nil }
        return String(cString: value)
    }

    /// A number tree's entries, through its /Kids, each value an element or an array of elements or nulls.
    private static func numbers(_ node: CGPDFDictionaryRef) -> [Int: [String?]] {
        var found: [Int: [String?]] = [:]
        var kids: CGPDFArrayRef?
        if CGPDFDictionaryGetArray(node, "Kids", &kids), let kids {
            for index in 0..<CGPDFArrayGetCount(kids) {
                var kid: CGPDFDictionaryRef?
                if CGPDFArrayGetDictionary(kids, index, &kid), let kid { found.merge(numbers(kid)) { a, _ in a } }
            }
        }
        var nums: CGPDFArrayRef?
        guard CGPDFDictionaryGetArray(node, "Nums", &nums), let nums else { return found }
        var index = 0
        while index + 1 < CGPDFArrayGetCount(nums) {
            var key: CGPDFInteger = 0
            guard CGPDFArrayGetInteger(nums, index, &key) else { break }
            var array: CGPDFArrayRef?
            var element: CGPDFDictionaryRef?
            if CGPDFArrayGetArray(nums, index + 1, &array), let array {
                found[key] = (0..<CGPDFArrayGetCount(array)).map { item in
                    var entry: CGPDFDictionaryRef?
                    return CGPDFArrayGetDictionary(array, item, &entry) && entry != nil ? entry.flatMap { name($0, "S") } : nil
                }
            } else if CGPDFArrayGetDictionary(nums, index + 1, &element), let element {
                found[key] = [name(element, "S")]
            }
            index += 2
        }
        return found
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
        guard let type = name(node, "S") else { return nil }
        var page: CGPDFDictionaryRef?
        let number = CGPDFDictionaryGetDictionary(node, "Pg", &page) ? pages.firstIndex { $0 == page }.map { $0 + 1 } : nil
        var mcids: [Int] = []
        var objects = 0
        var object: CGPDFObjectRef?
        if CGPDFDictionaryGetObject(node, "K", &object), let object {
            var value: CGPDFInteger = 0
            var array: CGPDFArrayRef?
            if CGPDFObjectGetValue(object, .integer, &value) {
                mcids.append(value)
            } else if CGPDFObjectGetValue(object, .array, &array), let array {
                for index in 0..<CGPDFArrayGetCount(array) {
                    var reference: CGPDFDictionaryRef?
                    if CGPDFArrayGetInteger(array, index, &value) {
                        mcids.append(value)
                    } else if CGPDFArrayGetDictionary(array, index, &reference), let reference, name(reference, "Type") == "OBJR" {
                        objects += 1
                    }
                }
            }
        }
        var attributes: CGPDFDictionaryRef?
        let scope = CGPDFDictionaryGetDictionary(node, "A", &attributes) ? attributes.flatMap { name($0, "Scope") } : nil
        return Element(type: type, lang: string(node, "Lang"), alt: string(node, "Alt"), page: number, mcids: mcids, children: kids(of: node, pages: pages), scope: scope, objects: objects)
    }
}

/// The text a page's content stream draws inside each marked-content id, read with CGPDFScanner.
private final class MarkedText {
    struct Mark {
        var mcid: Int?
        var artifact: Bool
    }

    var stack: [Mark] = []
    var byMCID: [Int: String] = [:]
    var unmarked = ""
    var artifacts = ""
    var sequences: [String] = []
    var images: [Int: Int] = [:]
    var fills: [Int: Int] = [:]
    var mcid: Int { stack.last(where: { $0.mcid != nil })?.mcid ?? -1 }

    static func read(_ page: CGPDFPage) -> MarkedText {
        let reader = MarkedText()
        guard let table = CGPDFOperatorTableCreate() else { return reader }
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
            let name = CGPDFScannerPopName(scanner, &tag) ? tag.map { String(cString: $0) } ?? "" : ""
            reader.stack.append(Mark(mcid: found ? mcid : nil, artifact: name == "Artifact"))
            reader.sequences.append(found ? "\(name):\(mcid)" : name)
        }
        CGPDFOperatorTableSetCallback(table, "BMC") { scanner, info in
            guard let info else { return }
            var tag: UnsafePointer<CChar>?
            let name = CGPDFScannerPopName(scanner, &tag) ? tag.map { String(cString: $0) } ?? "" : ""
            let reader = Unmanaged<MarkedText>.fromOpaque(info).takeUnretainedValue()
            reader.stack.append(Mark(mcid: nil, artifact: name == "Artifact"))
            reader.sequences.append(name)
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
        return reader
    }

    /// Text drawn with an embedded subset font comes back as glyph codes, so only its byte count is kept for those.
    func add(_ string: CGPDFStringRef) {
        let bytes = Data(bytes: CGPDFStringGetBytePtr(string)!, count: CGPDFStringGetLength(string))
        let text = String(data: bytes, encoding: .isoLatin1) ?? ""
        if stack.contains(where: \.artifact) {
            artifacts += text
        } else if let mcid = stack.last(where: { $0.mcid != nil })?.mcid {
            byMCID[mcid, default: ""] += text
        } else {
            unmarked += text
        }
    }
}
