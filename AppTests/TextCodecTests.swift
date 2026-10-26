import Foundation
import XCTest
@testable import Margin

final class TextCodecTests: XCTestCase {
    private func decode(_ bytes: [UInt8]) -> TextCodec.Decoded {
        TextCodec.decode(Data(bytes))
    }

    private func shape(_ ending: LineEnding, newline: Bool, encoding: TextEncoding = .utf8, bom: Bool = false) -> TextShape {
        TextShape(encoding: encoding, hasBOM: bom, lineEnding: ending, endsWithNewline: newline)
    }

    func testPlainUTF8WithLFAndATrailingNewline() {
        XCTAssertEqual(decode([0x61, 0x0A, 0x62, 0x0A]), .init(text: "a\nb\n", shape: shape(.lf, newline: true)))
    }

    func testUTF8WithBOMAndCRLFAndNoTrailingNewline() {
        XCTAssertEqual(decode([0xEF, 0xBB, 0xBF, 0x61, 0x0D, 0x0A, 0x62]), .init(text: "a\nb", shape: shape(.crlf, newline: false, bom: true)))
    }

    func testMixedEndingsTakeTheMajorityAndAllBecomeLF() {
        XCTAssertEqual(decode(Array("a\r\nb\r\nc\nd".utf8)), .init(text: "a\nb\nc\nd", shape: shape(.crlf, newline: false)))
    }

    func testClassicMacEndings() {
        XCTAssertEqual(decode(Array("a\rb\r".utf8)), .init(text: "a\nb\n", shape: shape(.cr, newline: true)))
    }

    func testATieBetweenEndingsAndNoEndingsAtAllBothMeanLF() {
        XCTAssertEqual(decode(Array("a\r\nb\nc".utf8)).shape.lineEnding, .lf)
        XCTAssertEqual(decode(Array("one line".utf8)), .init(text: "one line", shape: shape(.lf, newline: false)))
    }

    func testEmptyFile() {
        XCTAssertEqual(decode([]), .init(text: "", shape: shape(.lf, newline: false)))
    }

    func testUTF16LittleEndianWithBOM() {
        XCTAssertEqual(decode([0xFF, 0xFE, 0x61, 0x00, 0x0D, 0x00, 0x0A, 0x00]), .init(text: "a\n", shape: shape(.crlf, newline: true, encoding: .utf16LittleEndian, bom: true)))
    }

    func testUTF16BigEndianWithBOMAndASurrogatePair() {
        XCTAssertEqual(decode([0xFE, 0xFF, 0xD8, 0x3D, 0xDC, 0xDD, 0x00, 0x0A]), .init(text: "📝\n", shape: shape(.lf, newline: true, encoding: .utf16BigEndian, bom: true)))
    }

    func testDecomposedTextStaysDecomposed() {
        XCTAssertEqual(Array(decode([0x65, 0xCC, 0x81]).text.unicodeScalars), ["e", "\u{301}"])
    }

    func testLatin1BytesOpenReadOnlyWithReplacementCharacters() {
        XCTAssertEqual(decode([0x63, 0x61, 0x66, 0xE9, 0x0A]), .init(text: "caf\u{FFFD}\n", shape: shape(.lf, newline: true), readOnlyReason: TextCodec.undecodable))
    }

    func testUTF16WithAnOddByteCountOpensReadOnly() {
        XCTAssertEqual(decode([0xFF, 0xFE, 0x61, 0x00, 0x62]).readOnlyReason, TextCodec.undecodable)
    }

    /// UTF-16 without a BOM is ASCII bytes and NULs, which is valid UTF-8, so a NUL is the tell.
    /// Saving such a file as UTF-8 would break it.
    func testTextWithANulOpensReadOnly() {
        let files: [[UInt8]] = [[0x61, 0x00, 0x62, 0x00], [0x00, 0x61, 0x00, 0x62], Array("caf\u{0}e\n".utf8)]
        XCTAssertEqual(files.map { decode($0).readOnlyReason }, [TextCodec.undecodable, TextCodec.undecodable, TextCodec.undecodable])
    }

    func testDigestIsTheSHA256OfTheExactBytes() {
        XCTAssertEqual(TextCodec.digest(Data("a\nb\n".utf8)).hex, "911169ddaaf146aff539f58c26c489af3b892dff0fe283c1c264c65ae5aa59a2")
    }
}
