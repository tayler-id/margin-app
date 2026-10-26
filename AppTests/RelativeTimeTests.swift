import Foundation
import XCTest
@testable import Margin

final class RelativeTimeTests: XCTestCase {
    func testEachStepFromNowToLastYear() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "America/New_York"))
        let locale = Locale(identifier: "en_US")
        let now = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 10, day: 26, hour: 16, minute: 0)))
        func at(_ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0, year: Int = 2026) throws -> Date {
            try XCTUnwrap(calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)))
        }
        let cases: [(Date, String)] = [
            (now.addingTimeInterval(30), "Now"),
            (now.addingTimeInterval(-40), "Now"),
            (now.addingTimeInterval(-5 * 60), "5 min"),
            (now.addingTimeInterval(-59 * 60), "59 min"),
            (try at(10, 26, 13), "3 h"),
            (try at(10, 26, 0, 5), "15 h"),
            (try at(10, 25, 23), "Yesterday"),
            (try at(10, 22, 9), "Thu"),
            (try at(10, 20, 9), "Oct 20"),
            (try at(1, 3, 9), "Jan 3"),
            (try at(12, 31, 9, year: 2025), "Dec 31, 2025"),
        ]
        XCTAssertEqual(cases.map { RelativeTime.format($0.0, now: now, calendar: calendar, locale: locale) }, cases.map(\.1))
    }
}
