import XCTest
@testable import Margin

/// M16.5: back and forward through the notes opened this session.
final class HistoryTests: XCTestCase {
    private let a = NoteID(relativePath: "A.md"), b = NoteID(relativePath: "B.md"), c = NoteID(relativePath: "C.md"), d = NoteID(relativePath: "D.md")

    func testOpeningPushesTheNoteLeftAndBackAndForwardMoveBetweenTheStacks() {
        var history = History()
        history.opened(a, from: nil)
        history.opened(b, from: a)
        history.opened(c, from: b)
        XCTAssertEqual(history.back, [a, b])
        XCTAssertEqual(history.goBack(from: c), b)
        XCTAssertEqual(history.goBack(from: b), a)
        XCTAssertNil(history.goBack(from: a), "nothing before the first note")
        XCTAssertEqual(history.forward, [c, b])
        XCTAssertEqual(history.goForward(from: a), b)
        XCTAssertEqual(history.goForward(from: b), c)
        XCTAssertNil(history.goForward(from: c))
        XCTAssertEqual(history.back, [a, b])
    }

    func testOpeningAnotherNoteAfterGoingBackDropsTheForwardStack() {
        var history = History()
        history.opened(b, from: a)
        history.opened(c, from: b)
        _ = history.goBack(from: c)
        history.opened(d, from: b)
        XCTAssertEqual(history, History(back: [a, b], forward: []))
    }

    func testOpeningTheSameNoteAgainLeavesTheHistoryAlone() {
        var history = History()
        history.opened(b, from: a)
        history.opened(b, from: b)
        XCTAssertEqual(history, History(back: [a], forward: []))
    }

    func testADeletedNoteLeavesBothStacksAndARenamedNoteKeepsItsPlace() {
        var history = History()
        history.opened(b, from: a)
        history.opened(c, from: b)
        history.opened(a, from: c)
        _ = history.goBack(from: a)
        XCTAssertEqual(history, History(back: [a, b], forward: [a]))
        history.forget([a])
        XCTAssertEqual(history, History(back: [b], forward: []))
        history.moved(b, to: d)
        XCTAssertEqual(history, History(back: [d], forward: []))
    }

    func testTheBackStackKeepsTheLast100Notes() {
        var history = History()
        for n in 0..<150 { history.opened(NoteID(relativePath: "N\(n + 1).md"), from: NoteID(relativePath: "N\(n).md")) }
        XCTAssertEqual(history.back.count, 100)
        XCTAssertEqual(history.back.first, NoteID(relativePath: "N50.md"))
    }
}
