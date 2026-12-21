import Foundation
import XCTest
@testable import Margin

/// The Search Filters Cheat Sheet's rows live in bridge/search-filters.json, which the page shows.
/// Each row is parsed here with the Query search uses, so the sheet never shows a filter search
/// reads otherwise.
final class SearchFilterSheetTests: XCTestCase {
    private struct Sheet: Decodable {
        struct Row: Decodable { let section: String; let said: String; let gives: String; let makes: [String] }
        let rows: [Row]
    }

    private let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("bridge/search-filters.json")

    private func made(_ said: String) -> [String] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .current
        let now = Date(timeIntervalSince1970: 1_794_744_000)
        let query = Query(said, keys: ["status", "owner"], now: now, calendar: calendar)
        let day = { (date: Date?) -> String in
            guard let date else { return "*" }
            let parts = calendar.dateComponents([.year, .month, .day], from: date)
            return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
        }
        var out = query.headingsOnly ? ["headings"] : []
        for filter in query.filters {
            switch filter {
            case .tag(let tag): out.append("tag \(tag)")
            case .property(let key, let value): out.append("property \(key) \(value)")
            case .date(let field, let from, let to): out.append("\(field.rawValue) \(day(from))..\(day(to))")
            case .kind(let kind): out.append("kind \(kind)")
            }
        }
        for term in query.terms {
            switch term {
            case .word: out.append("word")
            case .phrase: out.append("phrase")
            case .pattern: out.append("pattern")
            default: out.append("other")
            }
        }
        return out
    }

    func testEveryRowIsReadAsTheSheetSays() throws {
        let sheet = try JSONDecoder().decode(Sheet.self, from: Data(contentsOf: file))
        XCTAssertEqual(sheet.rows.count, 18)
        for row in sheet.rows {
            XCTAssertEqual(made(row.said), row.makes, row.said)
        }
    }
}
