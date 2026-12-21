import XCTest
@testable import Margin

/// M24.101: a zip's parts, and each way a zip can lie. The bytes are a zip Python's zipfile wrote:
/// "a.txt" stored, "word/b.xml" deflated from 287 bytes to 19, and "empty" with nothing in it.
final class ZipArchiveTests: XCTestCase {
    private let zip = Data(base64Encoded: "UEsDBBQAAAAAAAA4bV2GphA2BQAAAAUAAAAFAAAAYS50eHRoZWxsb1BLAwQUAAAACAAAOG1deKMq4RMAAAAfAQAACgAAAHdvcmQvYi54bWyzKbfLTSxKz8xTGKXQKBv9cjsAUEsDBBQAAAAAAAA4bV0AAAAAAAAAAAAAAAAFAAAAZW1wdHlQSwECFAMUAAAAAAAAOG1dhqYQNgUAAAAFAAAABQAAAAAAAAAAAAAAgAEAAAAAYS50eHRQSwECFAMUAAAACAAAOG1deKMq4RMAAAAfAQAACgAAAAAAAAAAAAAAgAEoAAAAd29yZC9iLnhtbFBLAQIUAxQAAAAAAAA4bV0AAAAAAAAAAAAAAAAFAAAAAAAAAAAAAACAAWMAAABlbXB0eVBLBQYAAAAAAwADAJ4AAACGAAAAAAA=") ?? Data()

    // Where the zip's records are: the directory's entry for each part, and the record that ends it.
    private let aTxt = 134
    private let bXml = 185
    private let end = 292

    /// The zip with the bytes at `offset` replaced.
    private func changed(_ offset: Int, _ bytes: [UInt8]) -> Data {
        var data = zip
        data.replaceSubrange(offset..<(offset + bytes.count), with: bytes)
        return data
    }

    private func text(_ archive: ZipArchive, _ name: String) throws -> String? {
        try archive.part(name).map { String(decoding: $0, as: UTF8.self) }
    }

    func testAStoredPartADeflatedPartAndAnEmptyOneAreRead() throws {
        XCTAssertEqual(zip.count, 314)
        let archive = try ZipArchive(zip)
        XCTAssertEqual(archive.names, ["a.txt", "word/b.xml", "empty"])
        XCTAssertEqual(try text(archive, "a.txt"), "hello")
        XCTAssertEqual(try text(archive, "word/b.xml"), "<w>" + String(repeating: "margin ", count: 40) + "</w>")
        XCTAssertEqual(try text(archive, "empty"), "")
        XCTAssertNil(try archive.part("word/missing.xml"))
    }

    func testBytesThatAreNoZipAreRefused() {
        for data in [Data(), Data("hello, this is a text file and no zip at all".utf8), zip.prefix(280), zip.prefix(21)] {
            XCTAssertThrowsError(try ZipArchive(Data(data))) { XCTAssertEqual($0 as? ZipArchive.Unreadable, ZipArchive.Unreadable()) }
        }
        XCTAssertEqual(ZipArchive.Unreadable().localizedDescription, "This file is not a zip Margin can read.")
    }

    private func assertRefused(_ data: Data, part name: String, _ why: String, line: UInt = #line) {
        do {
            let archive = try ZipArchive(data)
            XCTAssertThrowsError(try archive.part(name), why, line: line) { XCTAssertEqual($0 as? ZipArchive.Unreadable, ZipArchive.Unreadable(), why, line: line) }
        } catch {
            XCTFail("\(why): the zip itself was refused, \(error)", line: line)
        }
    }

    func testAPartWhoseSizeChecksumOrPlaceIsALieIsRefused() {
        assertRefused(changed(bXml + 24, [0x20, 0x01, 0, 0]), part: "word/b.xml", "says it inflates to one byte more than it does")
        assertRefused(changed(bXml + 24, [0x1E, 0x01, 0, 0]), part: "word/b.xml", "says it inflates to one byte less than it does")
        assertRefused(changed(bXml + 16, [0x78, 0xA3, 0x2A, 0xE0]), part: "word/b.xml", "its checksum is another's")
        assertRefused(changed(aTxt + 16, [0x86, 0xA6, 0x10, 0x37]), part: "a.txt", "a stored part's checksum is another's")
        assertRefused(changed(bXml + 42, [0x00, 0x10, 0, 0]), part: "word/b.xml", "its bytes start past the file's end")
        assertRefused(changed(bXml + 42, [0x01, 0, 0, 0]), part: "word/b.xml", "its place holds no part's header")
        assertRefused(changed(bXml + 20, [0xFF, 0x0F, 0, 0]), part: "word/b.xml", "its packed bytes run past the file's end")
        assertRefused(changed(aTxt + 24, [0x04, 0, 0, 0]), part: "a.txt", "a stored part says it is shorter than its bytes")
    }

    func testAPartMarginCannotOpenIsRefusedAndTheOthersStillRead() throws {
        assertRefused(changed(bXml + 10, [99, 0]), part: "word/b.xml", "packed in a way Margin does not read")
        // The bytes are the part as it is, and the label still says a packing Margin does not know.
        assertRefused(changed(aTxt + 10, [99, 0]), part: "a.txt", "a part that is whole but labeled with a packing Margin does not read")
        assertRefused(changed(bXml + 8, [0x01, 0]), part: "word/b.xml", "encrypted")
        XCTAssertEqual(try text(try ZipArchive(changed(bXml + 10, [99, 0])), "a.txt"), "hello")
    }

    func testAPartThatSaysItInflatesPastTheLimitIsRefusedBeforeAnythingIsInflated() throws {
        XCTAssertEqual(ZipArchive.largestPart, 134_217_728)
        // 134,217,729 bytes, one more than the limit.
        assertRefused(changed(bXml + 24, [0x01, 0x00, 0x00, 0x08]), part: "word/b.xml", "one byte past the limit")
        // The part is the 287 bytes it says, and is still refused under a limit of 286.
        let archive = try ZipArchive(zip)
        XCTAssertThrowsError(try archive.part("word/b.xml", limit: 286)) { XCTAssertEqual($0 as? ZipArchive.Unreadable, ZipArchive.Unreadable()) }
        XCTAssertEqual(try archive.part("word/b.xml", limit: 287)?.count, 287)
    }

    func testAZipWithACommentIsReadAndANameGivenTwiceIsItsFirstPart() throws {
        var commented = changed(end + 20, [0x02, 0x00])
        commented.append(Data("hi".utf8))
        XCTAssertEqual(try ZipArchive(commented).names, ["a.txt", "word/b.xml", "empty"])
        let twice = try ZipArchive(WordDocumentTests.zip([("a.txt", Data("first".utf8)), ("b.txt", Data("other".utf8)), ("a.txt", Data("second".utf8))]))
        XCTAssertEqual(twice.names, ["a.txt", "b.txt"])
        XCTAssertEqual(try text(twice, "a.txt"), "first")
    }

    func testADirectoryThatIsALieIsRefused() {
        let lies: [(Data, String)] = [
            (changed(end + 10, [0xFF, 0xFF]), "more parts than a plain zip holds"),
            (changed(end + 10, [0x04, 0x00]), "says four parts and holds three"),
            (changed(end + 16, [0xFF, 0xFF, 0, 0]), "its directory starts past the file's end"),
            (changed(aTxt, [0x50, 0x4B, 0x07, 0x08]), "its first entry is no entry"),
            (changed(bXml + 28, [0xFF, 0x00]), "a name runs past the file's end"),
        ]
        for (data, why) in lies {
            XCTAssertThrowsError(try ZipArchive(data), why) { XCTAssertEqual($0 as? ZipArchive.Unreadable, ZipArchive.Unreadable(), why) }
        }
    }
}
