import XCTest
@testable import Margin

/// M50.10: what a folder or a missed answer leads to, as tables.
final class ChatRouterTests: XCTestCase {
    func testAFolderGoesWholeWhenItsWordsFitTheRoom() {
        let cases: [(words: Int, room: Int, route: ChatRouter.Folder)] = [
            (0, 1100, .whole), (1100, 1100, .whole), (1101, 1100, .searched), (6000, 6000, .whole), (6001, 6000, .searched), (48_000, 6000, .searched),
        ]
        for each in cases { XCTAssertEqual(ChatRouter.folder(words: each.words, room: each.room), each.route, "\(each)") }
    }

    func testSearchHarderReadsWhenTheModelTakesToolsAndWidensWhenItDoesNot() {
        let cases: [(takesTools: Bool, route: ChatRouter.Harder)] = [(true, .read), (false, .widen)]
        for each in cases { XCTAssertEqual(ChatRouter.harder(takesTools: each.takesTools), each.route, "\(each)") }
    }

    func testAnAnswerMissedWhenItSaysTheNotesGivenDoNotSay() {
        let cases: [(answer: String, missed: Bool)] = [
            ("Four metres. [[Pier]] \"forty metres\"", false),
            ("The notes given do not say.", true),
            ("The notes given do not say how deep the harbour is.", true),
            ("the notes given do not say", true),
            ("The notes say nothing about it.", false),
        ]
        for each in cases { XCTAssertEqual(ChatRouter.missed(each.answer), each.missed, each.answer) }
        XCTAssertTrue(Chat.instructions.contains("say exactly \"\(ChatRouter.notFound)\""))
    }
}
