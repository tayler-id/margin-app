import XCTest
@testable import Margin

/// M24.24: every open task across notes, each opening at its line.
final class OpenTasksTextTests: XCTestCase {
    func testEachOpenTaskGivesItsLineItsWordsAndTheHeadingAboveIt() {
        let text = "---\ntags: [a]\n---\nIntro\n- [ ] first\n\n## Week\n\n- [x] done\n* [ ]  second\n  1. [ ] nested\n```\n- [ ] in code\n```\nTitle\n===\n- [ ] under setext\n- [ ]\n- [ ]x not a task\n- [x] done, see [ ] below\n"
        XCTAssertEqual(OpenTasks.find(in: text), [
            TaskItem(line: 5, text: "first", heading: nil),
            TaskItem(line: 10, text: "second", heading: "Week"),
            TaskItem(line: 11, text: "nested", heading: "Week"),
            TaskItem(line: 17, text: "under setext", heading: "Title"),
        ])
    }

    func testFrontMatterAndWindowsLineEndsKeepTheLinesTrue() {
        XCTAssertEqual(OpenTasks.find(in: "---\n- [ ] a key's list\n---\n# A\r\n\r\n- [ ] one\r\n- [ ] two\r\n"), [
            TaskItem(line: 6, text: "one", heading: "A"),
            TaskItem(line: 7, text: "two", heading: "A"),
        ])
        XCTAssertEqual(OpenTasks.find(in: "---\r\ntags: [a]\r\n---\r\n- [ ] three\r\n"), [TaskItem(line: 4, text: "three", heading: nil)])
    }
}

@MainActor
final class OpenTasksModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let plan = NoteID(relativePath: "Plan.md")
    private let week = NoteID(relativePath: "Work/Week.md")
    private let planText = "# Plan\n\n## This week\n\n- [ ] Call the pier office\n- [x] Paid\n\n- [ ] Book the hall\n"

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("OpenTasksModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        let files = [
            "Plan.md": planText,
            "Work/Week.md": "Monday 🌊\n- [ ] Send the café notes\n\nFriday\n- [ ] Send the café notes\n",
            "Done.md": "- [x] all done\n- [ ]\n",
            "Other.md": "nothing\n",
        ]
        for (path, text) in files {
            try Data(text.utf8).write(to: root.appendingPathComponent(path))
        }
        let dates = ["Plan.md": 1_000, "Work/Week.md": 2_000, "Done.md": 3_000, "Other.md": 500]
        for (path, seconds) in dates {
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: TimeInterval(seconds))], ofItemAtPath: root.appendingPathComponent(path).path)
        }
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(NoteID(relativePath: "Other.md"))
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private var opened: [OpenDocument] { editor.sent.compactMap { if case .openDocument(let document) = $0 { document } else { nil } } }
    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }

    func testTheListHoldsEachNotesOpenTasksNewestNoteFirst() async {
        let list = await model.listTasks()
        XCTAssertEqual(list, TaskList(notes: [
            TaskNote(id: week, title: "Week", folder: "Work", tasks: [
                TaskItem(line: 2, text: "Send the café notes", heading: nil),
                TaskItem(line: 5, text: "Send the café notes", heading: nil),
            ]),
            TaskNote(id: plan, title: "Plan", folder: "", tasks: [
                TaskItem(line: 5, text: "Call the pier office", heading: "This week"),
                TaskItem(line: 8, text: "Book the hall", heading: "This week"),
            ]),
        ], more: 0), "Done.md holds only a done task and a box with no words, and Other.md none")
    }

    /// Done.md, newest, is read and gives nothing. Week.md reaches the limit, so Plan.md is not read.
    /// Other.md, oldest, holds no open task, so it is neither read nor counted.
    func testTheListStopsAfterTheNoteThatReachesTheLimitAndCountsTheNotesLeft() async {
        let first = await model.listTasks(limit: 1)
        XCTAssertEqual(first, TaskList(notes: [
            TaskNote(id: week, title: "Week", folder: "Work", tasks: [
                TaskItem(line: 2, text: "Send the café notes", heading: nil),
                TaskItem(line: 5, text: "Send the café notes", heading: nil),
            ]),
        ], more: 1))
        let two = await model.listTasks(limit: 2)
        XCTAssertEqual(two.notes.map(\.id), [week])
        XCTAssertEqual(two.more, 1)
        let three = await model.listTasks(limit: 3)
        XCTAssertEqual(three.notes.map(\.id), [week, plan])
        XCTAssertEqual(three.more, 0)
    }

    func testATaskOpensItsNoteWithTheCaretAtItsWords() async {
        await model.openTask(OpenTask(id: plan, line: 8, text: "Book the hall"))
        XCTAssertEqual(opened.map(\.id), [plan])
        XCTAssertEqual(opened.last?.selection, TextSelection(anchor: 67, head: 67))
        XCTAssertEqual(notices, [])
    }

    /// The offset counts UTF-16 units, as the page's does, so the wave before it counts 2.
    func testAMovedTaskIsFoundByItsWordsNearestItsOldLine() async {
        await model.openTask(OpenTask(id: plan, line: 2, text: "Book the hall"))
        XCTAssertEqual(opened.last?.selection, TextSelection(anchor: 67, head: 67))
        await model.openTask(OpenTask(id: week, line: 4, text: "Send the café notes"))
        XCTAssertEqual(opened.last?.selection, TextSelection(anchor: 50, head: 50))
        await model.openTask(OpenTask(id: week, line: 1, text: "Send the café notes"))
        XCTAssertEqual(opened.last?.selection, TextSelection(anchor: 16, head: 16))
    }

    func testAGoneTaskOpensItsNoteAtTheTopAndSaysSo() async {
        await model.openTask(OpenTask(id: plan, line: 6, text: "Paid"))
        XCTAssertEqual(opened.map(\.id), [plan])
        XCTAssertNil(opened.last?.selection)
        XCTAssertEqual(notices, ["That task is no longer open in Plan."])
        await model.openTask(OpenTask(id: NoteID(relativePath: "Gone.md"), line: 1, text: "Call"))
        XCTAssertEqual(opened.count, 1, "a note Margin does not list opens nothing")
        XCTAssertEqual(notices, ["That task is no longer open in Plan."], "and says nothing")
    }
}
