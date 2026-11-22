import CryptoKit
import XCTest
@testable import Margin

/// M42.2: the age codec against the C2SP CCTV vectors in `vendor/age-testkit`, and files Margin writes.
final class AgeTests: XCTestCase {
    private let testkit = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("vendor/age-testkit")

    private struct Vector {
        let name: String
        let expect: String
        let payload: String
        let identities: [String]
        let armored: Bool
        let file: Data
    }

    private func vectors() throws -> [Vector] {
        let names = try FileManager.default.contentsOfDirectory(atPath: testkit.path).filter { $0 != "README.md" }.sorted()
        return try names.map { name in
            let raw = try Data(contentsOf: testkit.appendingPathComponent(name))
            let split = try XCTUnwrap(raw.firstRange(of: Data("\n\n".utf8)), name)
            let header = String(decoding: raw[..<split.lowerBound], as: UTF8.self).split(separator: "\n").map { line -> (String, String) in
                let parts = line.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
                return (parts.first ?? "", parts.count > 1 ? parts[1] : "")
            }
            var file = Data(raw[split.upperBound...])
            if header.contains(where: { $0 == ("compressed", "zlib") }) {
                // zlib is two bytes of header, raw DEFLATE, and four of Adler-32, and Foundation inflates raw DEFLATE.
                file = try (file.dropFirst(2).dropLast(4) as NSData).decompressed(using: .zlib) as Data
            }
            let value = { (key: String) in header.first { $0.0 == key }?.1 ?? "" }
            return Vector(name: name, expect: value("expect"), payload: value("payload"), identities: header.filter { $0.0 == "identity" }.map(\.1), armored: value("armored") == "yes", file: file)
        }
    }

    private func outcome(_ vector: Vector) -> (String, Data) {
        let identities = vector.identities.compactMap(Age.Identity.init(encoded:))
        do {
            return ("success", try Age.decrypt(vector.file, with: identities, armored: vector.armored))
        } catch Age.Failure.armor {
            return ("armor failure", Data())
        } catch Age.Failure.header {
            return ("header failure", Data())
        } catch Age.Failure.noMatch {
            return ("no match", Data())
        } catch Age.Failure.hmac {
            return ("HMAC failure", Data())
        } catch Age.Failure.payload(let released) {
            return ("payload failure", released)
        } catch {
            return ("thrown \(error)", Data())
        }
    }

    private func hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    func testEveryVectorGivesTheOutcomeItExpectsAndReleasesThePayloadItNames() throws {
        let all = try vectors()
        XCTAssertEqual(all.count, 102)
        var wrong: [String] = []
        for vector in all {
            let (got, released) = outcome(vector)
            if got != vector.expect { wrong.append("\(vector.name): expected \(vector.expect), got \(got)") }
            else if !vector.payload.isEmpty, hex(released) != vector.payload { wrong.append("\(vector.name): released the wrong payload") }
        }
        XCTAssertEqual(wrong, [])
    }

    func testTheSpecsExampleIdentityGivesItsRecipient() throws {
        let identity = try XCTUnwrap(Age.Identity(encoded: "AGE-SECRET-KEY-1GFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPQ4EGAEX"))
        XCTAssertEqual(identity.recipient?.encoded, "age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj")
        XCTAssertEqual(identity.encoded, "AGE-SECRET-KEY-1GFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPQ4EGAEX")
        XCTAssertNil(Age.Identity(encoded: "AGE-SECRET-KEY-1GFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPQ4EGAEY"), "a wrong checksum is refused")
        XCTAssertNil(Age.Identity(encoded: "AGE-SECRET-KEY-1gfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpq4egaex"), "mixed case is refused")
    }

    func testAFileMarginWritesReadsBackArmoredOrNotAcrossChunks() throws {
        let identity = Age.Identity.generate()
        let recipient = try XCTUnwrap(identity.recipient)
        for size in [0, 5, 65536, 65537, 200_000] {
            let plain = Data((0..<size).map { UInt8($0 % 251) })
            for armored in [true, false] {
                let file = try Age.encrypt(plain, to: recipient, armored: armored)
                XCTAssertEqual(String(decoding: file.prefix(34), as: UTF8.self) == "-----BEGIN AGE ENCRYPTED FILE-----", armored, "size \(size)")
                XCTAssertEqual(try Age.decrypt(file, with: [identity]), plain, "size \(size), armored \(armored)")
            }
        }
        let other = Age.Identity.generate()
        XCTAssertThrowsError(try Age.decrypt(try Age.encrypt(Data("x".utf8), to: recipient), with: [other])) { XCTAssertEqual($0 as? Age.Failure, .noMatch) }
    }
}
