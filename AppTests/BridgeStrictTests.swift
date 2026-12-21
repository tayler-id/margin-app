import OSLog
import XCTest
@testable import Margin

@MainActor
final class BridgeStrictTests: XCTestCase {
    /// The decoder's verdict on one body: "accepted", or the reason it refused.
    private func verdict(_ decode: () throws -> Any) -> String {
        do {
            _ = try decode()
            return "accepted"
        } catch DecodingError.keyNotFound(let key, _) {
            return "missing \(key.stringValue)"
        } catch DecodingError.dataCorrupted(let context) {
            return context.debugDescription
        } catch {
            return "other: \(error)"
        }
    }

    private let save: [String: Any] = ["type": "save", "id": "A.md", "epoch": 2, "version": 3, "text": "x"]

    private func host() -> EditorHost {
        EditorHost(webRoot: FileManager.default.temporaryDirectory.appendingPathComponent("no-web-\(UUID().uuidString)"))
    }

    func testPageMessagesWithUnknownOrMissingFieldsOrANegativeVersionAreRefused() {
        var extra = save
        extra["notes"] = "drift"
        var missing = save
        missing["text"] = nil
        var negative = save
        negative["version"] = -3
        var negativeEpoch = save
        negativeEpoch["epoch"] = -1
        let bodies: [[String: Any]] = [
            save, extra, missing, negative, negativeEpoch,
            ["type": "ready", "bundleHash": "abc", "debug": true],
            ["type": "perf", "name": "keystroke", "ms": 3.5, "unit": "ms"],
        ]
        XCTAssertEqual(bodies.map { body in verdict { try decodeWebToNative(body) } }, [
            "accepted", "unknown field notes", "missing text", "version must not be negative", "epoch must not be negative",
            "unknown field debug", "unknown field unit",
        ])
    }

    func testFlushRepliesWithUnknownFieldsOrANegativeVersionAreRefused() {
        let replies: [[String: Any]] = [
            ["id": "A.md", "epoch": 1, "version": 2, "text": "x"],
            ["id": "A.md", "epoch": 1, "version": 2, "text": "x", "dirty": true],
            ["id": "A.md", "epoch": 1, "version": -1, "text": "x"],
            ["id": "A.md", "epoch": -1, "version": 2, "text": "x"],
            ["id": "A.md", "epoch": 1, "text": "x"],
        ]
        XCTAssertEqual(replies.map { reply in verdict { try decodeReply(FlushResult.self, from: reply) } }, [
            "accepted", "unknown field dirty", "version must not be negative", "epoch must not be negative", "missing version",
        ])
    }

    func testARefusedSaveNeverReachesTheModelAndThePageHearsWhy() async {
        let host = host()
        var saves: [Save] = []
        host.onSave = { saves.append($0); return SaveResult(outcome: .written) }
        var extra = save
        extra["notes"] = "drift"
        let (_, refusal) = await host.receive(extra)
        XCTAssertEqual(saves, [])
        XCTAssertEqual(refusal, "unknown field notes")
    }

    func testThePageHearsWhatHappenedToItsSave() async throws {
        let host = host()
        host.onSave = { _ in SaveResult(outcome: .failed, reason: "The disk is full.") }
        let (reply, error) = await host.receive(save)
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["outcome": "failed", "reason": "The disk is full."])
    }

    /// M24.171: a peek goes to the model's peek, not to the read for editing, and its answer goes back as it came.
    func testAPeekReachesThePeekAndThePageHearsItsAnswer() async {
        let host = host()
        var peeked: [NoteID] = []
        host.onPeekNote = { id in
            peeked.append(id)
            return NotePeek(text: "# Plan\n")
        }
        host.onReadNote = { _ in NoteRead(problem: "the read for editing") }
        let (reply, error) = await host.receive(["type": "peekNote", "id": "Projects/Plan.md"])
        XCTAssertNil(error)
        XCTAssertEqual(peeked, [NoteID(relativePath: "Projects/Plan.md")])
        XCTAssertEqual(reply as? NSDictionary, ["text": "# Plan\n"])
    }

    /// M24.18: a section move goes to the model's move, and its edits go back as they came.
    func testASectionMoveReachesTheMoveAndThePageHearsItsEdits() async {
        let host = host()
        var moves: [MoveSection] = []
        host.onMoveSection = { request in
            moves.append(request)
            return HeadingRenamed(edits: [HeadingRewrite.Edit(from: 11, to: 28, insert: "[[Sizes]]\n")])
        }
        host.onRenameHeading = { _ in HeadingRenamed(edits: []) }
        let (reply, error) = await host.receive(["type": "moveSection", "id": "Notes/Harbour.md", "epoch": 3, "text": "# Harbour\n\n## Sizes\n\nForty.\n", "from": 11, "to": 28, "body": "# Sizes\n\nForty.\n", "headings": ["Sizes"]])
        XCTAssertNil(error)
        XCTAssertEqual(moves.map(\.headings), [["Sizes"]])
        XCTAssertEqual(reply as? NSDictionary, ["edits": [["from": 11, "to": 28, "insert": "[[Sizes]]\n"]]])
    }

    /// M24.181: a merge goes to the model's merge, and the page hears no reply.
    func testAMergeReachesTheMerge() async {
        let host = host()
        var merges: [MergeNote] = []
        host.onMergeNote = { merges.append($0) }
        let (reply, error) = await host.receive(["type": "mergeNote", "id": "Notes/Harbour.md", "epoch": 3, "into": "Plan.md"])
        XCTAssertNil(error)
        XCTAssertNil(reply)
        XCTAssertEqual(merges, [MergeNote(id: NoteID(relativePath: "Notes/Harbour.md"), epoch: 3, into: NoteID(relativePath: "Plan.md"))])
    }

    /// M24.221: a Link from the footer's list goes to the model and gets no reply.
    func testALinkOfMentionsReachesTheModel() async {
        let host = host()
        var asked: [LinkMentions] = []
        host.onLinkMentions = { asked.append($0) }
        let (reply, error) = await host.receive(["type": "linkMentions", "id": "Plan.md", "epoch": 3, "note": "Notes/Draft.md"])
        XCTAssertNil(error)
        XCTAssertNil(reply)
        XCTAssertEqual(asked, [LinkMentions(id: NoteID(relativePath: "Plan.md"), epoch: 3, note: NoteID(relativePath: "Notes/Draft.md"))])
    }

    /// M24.23: a hovered link goes to the model, and its note comes back as the reply.
    func testAHoveredLinkReachesThePeekAndThePageHearsItsNote() async {
        let host = host()
        host.onPeekLink = { request in LinkPeek(id: NoteID(relativePath: "Plan.md"), title: "Plan", text: "# Plan\n", heading: request.target == "Plan#Light" ? "Light" : nil) }
        let (reply, error) = await host.receive(["type": "peekLink", "wikilink": true, "target": "Plan#Light"])
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["id": "Plan.md", "title": "Plan", "text": "# Plan\n", "heading": "Light"])
    }

    /// M24.24: the page asks for every open task, and the one chosen goes to the model.
    func testTheTaskListComesBackAndAChosenTaskReachesTheModel() async {
        let host = host()
        host.onListTasks = { TaskList(notes: [TaskNote(id: NoteID(relativePath: "Plan.md"), title: "Plan", folder: "", tasks: [TaskItem(line: 3, text: "Call")])], more: 4) }
        var opened: [OpenTask] = []
        host.onOpenTask = { opened.append($0) }
        let (reply, error) = await host.receive(["type": "listTasks"])
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["notes": [["id": "Plan.md", "title": "Plan", "folder": "", "tasks": [["line": 3, "text": "Call"]]]], "more": 4])
        let (none, refused) = await host.receive(["type": "openTask", "id": "Plan.md", "line": 3, "text": "Call"])
        XCTAssertNil(refused)
        XCTAssertNil(none)
        XCTAssertEqual(opened, [OpenTask(id: NoteID(relativePath: "Plan.md"), line: 3, text: "Call")])
    }

    /// M24.57: the page asks for the folder's agent files and asks to show one, and both reach the model.
    func testAgentFilesComeBackAndAShowReachesTheModel() async {
        let host = host()
        var shown: [String] = []
        host.onReadAgentFiles = { AgentFileList(files: [AgentFile(path: "CLAUDE.md", text: "# x\n")], tooBig: []) }
        host.onShowAgentFile = { shown.append($0) }
        let (reply, error) = await host.receive(["type": "readAgentFiles"])
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["files": [["path": "CLAUDE.md", "text": "# x\n"]], "tooBig": []])
        let (none, showError) = await host.receive(["type": "showAgentFile", "path": ".claude/agents/r.md"])
        XCTAssertNil(showError)
        XCTAssertNil(none)
        XCTAssertEqual(shown, [".claude/agents/r.md"])
    }

    /// M24.531: the page asks for a note's Vale files, and they come back.
    func testValeFilesComeBack() async {
        let host = host()
        host.onReadValeFiles = { id in ValeFiles(ini: ValeIniFile(text: "StylesPath = s\n", path: id.relativePath), files: []) }
        let (reply, error) = await host.receive(["type": "readValeFiles", "id": "Trip/Pier.md"])
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["ini": ["text": "StylesPath = s\n", "path": "Trip/Pier.md"], "files": []])
    }

    /// M24.53: the page asks for a file inside the notes folder, and its answer comes back.
    func testAProjectFileComesBack() async {
        let host = host()
        host.onReadProjectFile = { request in request.path == "gone.yaml" ? ProjectFile(missing: true) : ProjectFile(text: "from \(request.id.relativePath)\n") }
        let (found, error) = await host.receive(["type": "readProjectFile", "id": "Trip/Pier.md", "path": "./post.yaml"])
        XCTAssertNil(error)
        XCTAssertEqual(found as? NSDictionary, ["text": "from Trip/Pier.md\n"])
        let (gone, _) = await host.receive(["type": "readProjectFile", "id": "Trip/Pier.md", "path": "gone.yaml"])
        XCTAssertEqual(gone as? NSDictionary, ["missing": true])
    }

    /// M24.52: the page asks for the .editorconfig files of a note's folder, and they come back.
    func testEditorConfigsComeBack() async {
        let host = host()
        host.onReadEditorConfigs = { id in EditorConfigs(files: [FoundEditorConfig(text: "root = true\n", folder: id.relativePath)]) }
        let (reply, error) = await host.receive(["type": "readEditorConfigs", "id": "Trip/Code.md"])
        XCTAssertNil(error)
        XCTAssertEqual(reply as? NSDictionary, ["files": [["text": "root = true\n", "folder": "Trip/Code.md"]]])
    }

    /// M24.26: the page asks for a note's snapshots and for one snapshot's text.
    func testSnapshotsAndASnapshotsTextComeBack() async {
        let host = host()
        host.onListSnapshots = { id in SnapshotList(snapshots: id.relativePath == "Plan.md" ? [SnapshotItem(name: "2026-11-13 10.42.00.md", at: "2026-11-13T10:42:00Z")] : []) }
        host.onReadSnapshot = { request in NotePeek(text: "# Plan from \(request.name)\n") }
        let (list, error) = await host.receive(["type": "listSnapshots", "id": "Plan.md"])
        XCTAssertNil(error)
        XCTAssertEqual(list as? NSDictionary, ["snapshots": [["name": "2026-11-13 10.42.00.md", "at": "2026-11-13T10:42:00Z"]]])
        let (text, refused) = await host.receive(["type": "readSnapshot", "id": "Plan.md", "name": "2026-11-13 10.42.00.md"])
        XCTAssertNil(refused)
        XCTAssertEqual(text as? NSDictionary, ["text": "# Plan from 2026-11-13 10.42.00.md\n"])
    }

    /// M24.271: the backups, a backup's notes and a restore come back, and Show in Finder reaches the model.
    func testBackupsReachTheModelAndComeBack() async {
        let host = host()
        var shown: [String] = []
        host.onListBackups = { BackupList(backups: [BackupItem(name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", files: 2)]) }
        host.onListBackupNotes = { name in BackupNotes(notes: [BackupNote(path: "\(name)/Plan.md", state: .gone)]) }
        host.onRestoreFromBackup = { request in BackupRestored(said: "Restored \(request.path).", failed: false) }
        host.onShowBackup = { shown.append($0) }
        let (list, listError) = await host.receive(["type": "listBackups"])
        XCTAssertNil(listError)
        XCTAssertEqual(list as? NSDictionary, ["backups": [["name": "2026-11-14 10.30.00", "at": "2026-11-14T10:30:00Z", "files": 2]]])
        let (notes, _) = await host.receive(["type": "listBackupNotes", "name": "B"])
        XCTAssertEqual(notes as? NSDictionary, ["notes": [["path": "B/Plan.md", "state": "gone"]]])
        let (restored, _) = await host.receive(["type": "restoreFromBackup", "name": "B", "path": "Plan.md"])
        XCTAssertEqual(restored as? NSDictionary, ["said": "Restored Plan.md.", "failed": false])
        let (none, showError) = await host.receive(["type": "showBackup", "name": "B"])
        XCTAssertNil(showError)
        XCTAssertNil(none)
        XCTAssertEqual(shown, ["B"])
    }

    /// M24.321: Export Section… reaches the host with the section and its bundle.
    func testASectionToExportReachesTheHost() async {
        let host = host()
        var asked: [ExportSection] = []
        host.onExportSection = { asked.append($0) }
        let (reply, error) = await host.receive(["type": "exportSection", "id": "Plan.md", "text": "# Light\n", "bundle": ["title": "Light", "text": "# Light\n", "images": []]])
        XCTAssertNil(error)
        XCTAssertNil(reply)
        XCTAssertEqual(asked, [ExportSection(id: NoteID(relativePath: "Plan.md"), text: "# Light\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n", images: []))])
    }

    func testOnlyTheFirstReadyCounts() async {
        let host = host()
        _ = await host.receive(["type": "ready", "bundleHash": "first"])
        _ = await host.receive(["type": "ready", "bundleHash": "second"])
        XCTAssertEqual(host.loadedBundleHash, "first")
        XCTAssertEqual(host.container.accessibilityValue() as? String, "first")
    }

    func testMessagesNativeDoesNotHandleAreLoggedAtErrorLevel() async throws {
        let host = host()
        let marker = "log test start \(UUID().uuidString)"
        Logger(subsystem: "com.tayler.margin", category: "editor").error("\(marker, privacy: .public)")
        let bodies: [[String: Any]] = [
            ["type": "openLink", "href": "https://commonmark.org/help/"],
            ["type": "openWikiLink", "target": "Groceries", "create": false],
            ["type": "pasteImage", "mime": "image/png", "base64": "iVBORw0KGgo="],
            ["type": "perf", "name": "keystroke", "ms": 1.5],
            ["type": "ready", "bundleHash": "first"],
            ["type": "ready", "bundleHash": "second"],
        ]
        for body in bodies { _ = await host.receive(body) }
        let store = try OSLogStore(scope: .currentProcessIdentifier)
        // Under load the store can return one entry twice, side by side, as in issue #12. Two log
        // calls on one thread never share a timestamp, so an entry counts once by its time, thread
        // and text, and native logging a line twice still shows twice.
        var seen = Set<String>()
        let messages = try store.getEntries(at: store.position(date: Date().addingTimeInterval(-60)))
            .compactMap { $0 as? OSLogEntryLog }
            .filter { $0.subsystem == "com.tayler.margin" && $0.category == "editor" && $0.level == .error }
            .filter { seen.insert("\($0.date.timeIntervalSince1970) \($0.threadIdentifier) \($0.composedMessage)").inserted }
            .map(\.composedMessage)
        let errors = messages.drop { $0 != marker }.dropFirst().filter { $0.hasPrefix("unhandled") || $0.hasPrefix("ignored") }
        XCTAssertEqual(Array(errors), [
            "unhandled page message perf",
            "ignored a second ready, bundleHash=second",
        ])
    }

    func testLinksThePageOpensReachTheirHandlers() async {
        let host = host()
        var links: [String] = []
        var wikilinks: [String] = []
        host.onOpenLink = { links.append($0) }
        host.onOpenWikiLink = { wikilinks.append("\($0) \($1)") }
        _ = await host.receive(["type": "openLink", "href": "../Other.md#part"])
        _ = await host.receive(["type": "openWikiLink", "target": "Groceries", "create": true])
        _ = await host.receive(["type": "openWikiLink", "target": "Scan.pdf", "create": false])
        XCTAssertEqual(links, ["../Other.md#part"])
        XCTAssertEqual(wikilinks, ["Groceries true", "Scan.pdf false"])
    }

    /// A pasted image comes back as the path native wrote it to, and a failure as its reason.
    func testAPastedImageIsAnsweredWithItsPathOrWhyItFailed() async throws {
        let host = host()
        var pasted: [PasteImage] = []
        host.onPasteImage = { image in
            pasted.append(image)
            if image.mime == "image/png" { return PasteImageResult(relativePath: "attachments/2026-11-01 14.20.03.png") }
            throw CocoaError(.fileWriteOutOfSpace)
        }
        let (reply, error) = await host.receive(["type": "pasteImage", "mime": "image/png", "base64": "iVBORw0KGgo="])
        XCTAssertNil(error)
        XCTAssertEqual(try XCTUnwrap(reply as? [String: Any])["relativePath"] as? String, "attachments/2026-11-01 14.20.03.png")
        let (failed, reason) = await host.receive(["type": "pasteImage", "mime": "image/gif", "base64": "R0lGOA=="])
        XCTAssertNil(failed)
        XCTAssertEqual(reason, CocoaError(.fileWriteOutOfSpace).localizedDescription)
        XCTAssertEqual(pasted, [PasteImage(mime: "image/png", base64: "iVBORw0KGgo="), PasteImage(mime: "image/gif", base64: "R0lGOA==")])
    }

    /// `[[` completion asks for the notes each time its list opens, and an extra field is refused.
    func testListNotesAnswersWithTheIdsTheModelGives() async throws {
        let host = host()
        host.onListNotes = { [NoteID(relativePath: "Groceries.md"), NoteID(relativePath: "Work/Plans.md")] }
        let (reply, error) = await host.receive(["type": "listNotes"])
        XCTAssertNil(error)
        let ids = try XCTUnwrap(reply as? [String: Any])["ids"] as? [String]
        XCTAssertEqual(ids, ["Groceries.md", "Work/Plans.md"])
        let (_, refused) = await host.receive(["type": "listNotes", "folder": "Work"])
        XCTAssertEqual(refused, "unknown field folder")
    }

    /// New Note from Template (M18.4): the page names the template, and an extra field is refused.
    func testNewNoteFromTemplateHandsTheTemplatesNameToTheApp() async throws {
        let host = host()
        var chosen: [String] = []
        host.onNewNoteFromTemplate = { chosen.append($0) }
        let (_, error) = await host.receive(["type": "newNoteFromTemplate", "template": "Meeting notes"])
        XCTAssertNil(error)
        XCTAssertEqual(chosen, ["Meeting notes"])
        let (_, refused) = await host.receive(["type": "newNoteFromTemplate", "template": "Spec", "title": "Roadmap"])
        XCTAssertEqual(refused, "unknown field title")
        XCTAssertEqual(chosen, ["Meeting notes"])
    }

    /// New Tab (M41.F6): the page asks for a blank note, and a field is refused.
    func testNewBlankNoteAsksTheAppForANote() async throws {
        let host = host()
        var asked = 0
        host.onNewBlankNote = { asked += 1 }
        let (_, error) = await host.receive(["type": "newBlankNote"])
        XCTAssertNil(error)
        XCTAssertEqual(asked, 1)
        let (_, refused) = await host.receive(["type": "newBlankNote", "title": "Roadmap"])
        XCTAssertEqual(refused, "unknown field title")
        XCTAssertEqual(asked, 1)
    }

    /// Save Chat as Note (M41.5): the page names the chat, and native's answer goes back as it is.
    func testChatSaveHandsTheChatToTheAppAndAnswersWithTheNote() async throws {
        let host = host()
        var asked: [String] = []
        host.onChatSave = { chat in
            asked.append(chat)
            return ChatSaved(title: "How deep is the harbour?")
        }
        let (reply, error) = await host.receive(["type": "chatSave", "chat": "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11"])
        XCTAssertNil(error)
        XCTAssertEqual(asked, ["6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11"])
        XCTAssertEqual(try XCTUnwrap(reply as? [String: Any])["title"] as? String, "How deep is the harbour?")
    }

    /// Recognize Text (M41.6): the page names the note and the path, and native's answer goes back as it is.
    func testRecognizeTextHandsTheNoteAndPathToTheApp() async throws {
        let host = host()
        var asked: [RecognizeTextRequest] = []
        host.onRecognizeText = { request in
            asked.append(request)
            return TextRecognized(markdown: "- Check the lamps")
        }
        let (reply, error) = await host.receive(["type": "recognizeText", "id": "Trip/Pier.md", "path": "Pier.png"])
        XCTAssertNil(error)
        XCTAssertEqual(asked, [RecognizeTextRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "Pier.png")])
        XCTAssertEqual(try XCTUnwrap(reply as? [String: Any])["markdown"] as? String, "- Check the lamps")
    }

    /// Describe Image (M41.7): each of its two messages reaches its own handler with the note and path, and the answer goes back as it is.
    func testDescribeImageHandsTheNoteAndPathToTheApp() async throws {
        let host = host()
        var planned: [ImageRequest] = []
        var described: [ImageRequest] = []
        host.onImageToDescribe = { request in
            planned.append(request)
            return ImageToDescribe(name: "lamp.png", bytes: 48213, tokens: 20)
        }
        host.onDescribeImage = { request in
            described.append(request)
            return ImageDescribed(alt: "A brass lamp", caption: "The north lamp")
        }
        let (plan, planError) = await host.receive(["type": "imageToDescribe", "id": "Trip/Pier.md", "path": "lamp.png"])
        XCTAssertNil(planError)
        XCTAssertEqual(planned, [ImageRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "lamp.png")])
        XCTAssertEqual(described, [])
        XCTAssertEqual(try XCTUnwrap(plan as? [String: Any])["tokens"] as? Int, 20)
        let (reply, error) = await host.receive(["type": "describeImage", "id": "Trip/Pier.md", "path": "lamp.png"])
        XCTAssertNil(error)
        XCTAssertEqual(described, [ImageRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "lamp.png")])
        XCTAssertEqual(try XCTUnwrap(reply as? [String: Any])["alt"] as? String, "A brass lamp")
    }

    /// A snippet that prints `$CLIPBOARD` asks for it (M18.3). No test here reads the Mac's own clipboard.
    func testReadClipboardAnswersWithTheTextTheAppGives() async throws {
        let host = host()
        let (empty, _) = await host.receive(["type": "readClipboard"])
        XCTAssertEqual(try XCTUnwrap(empty as? [String: Any])["text"] as? String, "")
        host.onReadClipboard = { "copied in Safari\n" }
        let (reply, error) = await host.receive(["type": "readClipboard"])
        XCTAssertNil(error)
        XCTAssertEqual(try XCTUnwrap(reply as? [String: Any])["text"] as? String, "copied in Safari\n")
        let (_, refused) = await host.receive(["type": "readClipboard", "kind": "html"])
        XCTAssertEqual(refused, "unknown field kind")
    }

    /// M1-P2-1: a crashed web content process leaves a blank editor unless the page reloads.
    func testAWebContentCrashWaitsForTheReloadedPageAndReportsIt() async {
        let host = host()
        var reloaded = 0
        host.onReloaded = { reloaded += 1 }
        _ = await host.receive(["type": "ready", "bundleHash": "abc"])
        host.webViewWebContentProcessDidTerminate(host.webView)
        XCTAssertNil(host.loadedBundleHash, "a crashed page is not ready")
        XCTAssertEqual(reloaded, 0)
        _ = await host.receive(["type": "ready", "bundleHash": "abc"])
        XCTAssertEqual(host.loadedBundleHash, "abc")
        XCTAssertEqual(reloaded, 1, "the reloaded page's ready is reported once")
        _ = await host.receive(["type": "ready", "bundleHash": "abc"])
        XCTAssertEqual(reloaded, 1, "a second ready without a crash is ignored")
    }
}
