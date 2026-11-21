import Foundation

/// Describe Image (M41.7, D35): Claude writes an image's alt text and caption, which fill the Alt
/// text and caption sheet. The kinds and limits are Claude's vision page, read on 2026-11-21: PNG,
/// JPEG, GIF and WebP, at most 10 MB once base64-encoded and 8000 pixels a side, read as one token a
/// 28-pixel square, and on Claude 4.7 and later scaled down to fit a 2,576-pixel long edge and 4,784 tokens.
enum ImageDescription {
    struct Text: Equatable {
        var alt: String
        var caption: String
    }

    /// The most bytes an image may have, so its base64 stays within 10 MB.
    static let largest = 7_500_000
    static let side = 8000
    static let longEdge = 2576.0
    static let mostTokens = 4784

    static let instructions = "You write alt text and captions for images in Markdown notes."
    static let task = "Write alt text for this image: one plain sentence of at most 125 characters that says what it shows to someone who cannot see it, without starting with Image of or Picture of. Then write a caption: one short sentence a reader sees under the image."

    /// The kind an image's first bytes name, or nil for one Claude does not read.
    static func mediaType(_ data: Data) -> String? {
        let bytes = [UInt8](data.prefix(12))
        if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return "image/png" }
        if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
        if bytes.starts(with: Array("GIF87a".utf8)) || bytes.starts(with: Array("GIF89a".utf8)) { return "image/gif" }
        if bytes.count == 12, bytes.starts(with: Array("RIFF".utf8)), Array(bytes[8..<12]) == Array("WEBP".utf8) { return "image/webp" }
        return nil
    }

    /// The visual tokens Claude reads an image of this size as, after it scales the image down.
    /// Past the long edge the scale is exact, and past the token limit this steps down until it fits,
    /// which can count a little under Claude's own rule for the estimate.
    static func tokens(width: Int, height: Int) -> Int {
        guard width > 0, height > 0 else { return 0 }
        let count = { (scale: Double) in Int((Double(width) * scale / 28).rounded(.up)) * Int((Double(height) * scale / 28).rounded(.up)) }
        var scale = min(1, longEdge / Double(max(width, height)))
        while count(scale) > mostTokens { scale *= 0.99 }
        return count(scale)
    }

    static func request(for image: AIImage) -> AIRequest {
        AIRequest(instructions: instructions, context: [], task: task, text: "", format: .imageText, images: [image])
    }

    /// The reply's alt text and caption, or nil when it is not the JSON the format asks for.
    static func read(_ reply: String) -> Text? {
        guard let json = (try? JSONSerialization.jsonObject(with: Data(reply.utf8))) as? [String: Any],
              let alt = json["alt"] as? String, let caption = json["caption"] as? String else { return nil }
        return Text(alt: alt.trimmingCharacters(in: .whitespacesAndNewlines), caption: caption.trimmingCharacters(in: .whitespacesAndNewlines))
    }
}
