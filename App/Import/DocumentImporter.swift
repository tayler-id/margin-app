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
    }

    var reader: Reader
    var body: String
    var images: [ImportedImage] = []
    var losses: [ImportLoss] = []
    var headings = 0
}

enum DocumentImporter {
    struct Unsupported: LocalizedError, Equatable {
        var errorDescription: String? { "Margin imports HTML, plain text, RTF, RTFD, OpenDocument and Word files." }
    }

    /// The file name extensions Import Document takes, which the open panel offers.
    static let extensions = ["html", "htm", "txt", "text", "rtf", "rtfd", "odt", "doc", "docx"]

    static func read(_ url: URL) throws -> ImportedDocument {
        switch url.pathExtension.lowercased() {
        case "html", "htm":
            return ImportedDocument(reader: .html, body: try text(of: url))
        case "txt", "text":
            return ImportedDocument(reader: .plainText, body: try text(of: url))
        case "rtf", "rtfd", "odt", "doc", "docx":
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
