import XCTest
@testable import Margin

/// M41.7: Describe Image's request to Claude, the image kinds and sizes Claude takes, and the reply
/// read back as alt text and a caption. The limits are Claude's vision page, read on 2026-11-21.
final class ImageDescriptionTests: XCTestCase {
    func testAnImagesKindComesFromItsFirstBytes() {
        XCTAssertEqual(ImageDescription.mediaType(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])), "image/png")
        XCTAssertEqual(ImageDescription.mediaType(Data([0xFF, 0xD8, 0xFF, 0xE0, 0x00])), "image/jpeg")
        XCTAssertEqual(ImageDescription.mediaType(Data("GIF89a....".utf8)), "image/gif")
        XCTAssertEqual(ImageDescription.mediaType(Data("RIFF\u{0}\u{0}\u{0}\u{0}WEBPVP8 ".utf8)), "image/webp")
        XCTAssertNil(ImageDescription.mediaType(Data("%PDF-1.7".utf8)))
        XCTAssertNil(ImageDescription.mediaType(Data("RIFF\u{0}\u{0}\u{0}\u{0}WAVEfmt ".utf8)))
        XCTAssertNil(ImageDescription.mediaType(Data()))
    }

    /// The vision page's own table for the high-resolution tier, which Claude Opus 5.5 is on.
    func testVisualTokensFollowTheVisionPagesTable() {
        XCTAssertEqual(ImageDescription.tokens(width: 200, height: 200), 64)
        XCTAssertEqual(ImageDescription.tokens(width: 1000, height: 1000), 1296)
        XCTAssertEqual(ImageDescription.tokens(width: 1092, height: 1092), 1521)
        XCTAssertEqual(ImageDescription.tokens(width: 1920, height: 1080), 2691)
        XCTAssertEqual(ImageDescription.tokens(width: 2000, height: 1500), 3888)
        XCTAssertEqual(ImageDescription.tokens(width: 3840, height: 2160), 4784)
        XCTAssertLessThanOrEqual(ImageDescription.tokens(width: 2576, height: 2576), 4784)
        // A long, thin image is under the token limit as it is, and only the long edge scales it: 92 by 4, not 108 by 4.
        XCTAssertEqual(ImageDescription.tokens(width: 3000, height: 100), 368)
    }

    /// The image goes as a base64 image block before the task, and the reply must be the alt text and caption's JSON.
    func testTheRequestBodySendsTheImageBeforeTheTask() throws {
        let image = AIImage(mediaType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]))
        let body = ClaudeProvider.requestBody(for: ImageDescription.request(for: image), model: .opus)
        let text: [String: Any] = ["type": "string"]
        let expected: [String: Any] = [
            "model": "claude-opus-5-5", "max_tokens": 64000, "stream": true, "thinking": ["type": "adaptive"], "fallbacks": "default",
            "output_config": ["effort": "medium", "format": ["type": "json_schema", "schema": ["type": "object", "properties": ["alt": text, "caption": text], "required": ["alt", "caption"], "additionalProperties": false]]],
            "system": [["type": "text", "text": "You write alt text and captions for images in Markdown notes.", "cache_control": ["type": "ephemeral"]]],
            "messages": [["role": "user", "content": [
                ["type": "image", "source": ["type": "base64", "media_type": "image/png", "data": "iVBORw=="]],
                ["type": "text", "text": "Write alt text for this image: one plain sentence of at most 125 characters that says what it shows to someone who cannot see it, without starting with Image of or Picture of. Then write a caption: one short sentence a reader sees under the image."],
            ]]],
        ]
        let sorted = { (object: [String: Any]) in String(decoding: try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]), as: UTF8.self) }
        XCTAssertEqual(try sorted(body), try sorted(expected))
    }

    func testTheReplyReadsAsAltTextAndCaption() {
        XCTAssertEqual(ImageDescription.read("{\"alt\": \"A brass lamp on the north pier\", \"caption\": \"The north lamp at dusk\"}"), ImageDescription.Text(alt: "A brass lamp on the north pier", caption: "The north lamp at dusk"))
        XCTAssertEqual(ImageDescription.read("{\"alt\": \"  A lamp \\n\", \"caption\": \"\"}"), ImageDescription.Text(alt: "A lamp", caption: ""))
        XCTAssertNil(ImageDescription.read("A brass lamp"))
        XCTAssertNil(ImageDescription.read("{\"alt\": \"A lamp\"}"))
    }
}
