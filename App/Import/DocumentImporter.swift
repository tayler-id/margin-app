import AppKit

/// A document read for import (M24.10): what the page converts, with what the reading itself dropped.
struct ImportedDocument: Equatable, Sendable {
    enum Reader: Equatable, Sendable {
        /// An HTML file, whose text is the HTML.
        case html
        /// A plain text file, whose text is the note.
        case plainText
        /// Rich text read by macOS's document reader and written out as plain HTML.
        case macOS
        /// A Word file read by Margin's own reader (M24.101).
        case word
    }

    var reader: Reader
    var body: String
    var images: [ImportedImage] = []
    var losses: [ImportLoss] = []
    var headings = 0
}

enum DocumentImporter {
    struct Unsupported: LocalizedError, Equatable {
        var errorDescription: String? { "Margin imports Markdown, HTML, plain text, RTF, RTFD, OpenDocument and Word files, and folders, zips, TextBundles and Evernote exports of notes." }
    }

    /// The file name extensions Import Document takes, which the open panel offers.
    static let extensions = ["html", "htm", "txt", "text", "md", "markdown", "rtf", "rtfd", "odt", "doc", "docx"]

    /// What Import… takes besides a document: a zip or a TextPack of notes, a TextBundle, and an Evernote export. A folder is taken too (M24.11, M24.111).
    static let collections = ["zip", "textbundle", "textpack", "enex"]

    static func read(_ url: URL) throws -> ImportedDocument {
        switch url.pathExtension.lowercased() {
        case "html", "htm":
            return ImportedDocument(reader: .html, body: try text(of: url))
        case "txt", "text", "md", "markdown":
            return ImportedDocument(reader: .plainText, body: try text(of: url))
        case "docx":
            // A file named .docx that is no Word zip, as an old Word file renamed can be, is left to macOS's reader.
            guard let data = try? Data(contentsOf: url), let converted = try? WordDocument.read(data) else { fallthrough }
            return ImportedDocument(reader: .word, body: converted.html, images: converted.images, losses: converted.losses)
        case "rtf", "rtfd", "odt", "doc":
            let converted = RichTextHTML.convert(try NSAttributedString(url: url, options: [:], documentAttributes: nil))
            return ImportedDocument(reader: .macOS, body: converted.html, images: converted.images, losses: converted.losses, headings: converted.headings)
        default:
            throw Unsupported()
        }
    }

    /// A text file's text. Bytes that are neither UTF-8 nor UTF-16 are read as Windows-1252, which gives every byte a character.
    private static func text(of url: URL) throws -> String {
        let data = try Data(contentsOf: url)
        let decoded = TextCodec.decode(data)
        guard decoded.readOnlyReason != nil, let latin = String(data: data, encoding: .windowsCP1252) else { return decoded.text }
        return latin.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }
}
