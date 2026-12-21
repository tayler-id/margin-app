import Foundation
import XCTest
@testable import Margin

final class BridgeFixtureTests: XCTestCase {
    private let fixtures = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("bridge/fixtures")

    private let cafe = NoteID(relativePath: "Journal/Café.md")
    private let aiSpan = AuthorshipSpan(from: 4, to: 7, quote: "dos", source: AuthorshipSource(kind: .ai, provider: "claude", model: "claude-opus-5-5", at: "2026-11-06T12:00:00.000Z"))

    private func names(in directory: String) throws -> Set<String> {
        let files = try FileManager.default.contentsOfDirectory(atPath: fixtures.appendingPathComponent(directory).path)
        return Set(files.filter { $0.hasSuffix(".json") }.map { String($0.dropLast(".json".count)) })
    }

    /// Decodes the fixture, compares it with the literal, and re-encodes it to the same JSON,
    /// so a field Swift does not model fails here instead of being dropped.
    private func assertFixture<T: Codable & Equatable>(_ path: String, decodesTo expected: T, file: StaticString = #filePath, line: UInt = #line) throws {
        let raw = try Data(contentsOf: fixtures.appendingPathComponent(path))
        let decoded = try JSONDecoder().decode(T.self, from: raw)
        XCTAssertEqual(decoded, expected, path, file: file, line: line)
        let original = try JSONSerialization.jsonObject(with: raw) as? NSDictionary
        let reencoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(decoded)) as? NSDictionary
        XCTAssertNotNil(original, path, file: file, line: line)
        XCTAssertEqual(reencoded, original, "\(path) round trip", file: file, line: line)
    }

    /// A page that answers null, or anything JSON cannot hold, gets an error back instead of the
    /// Objective-C exception JSONSerialization raises, which no Swift code can catch.
    func testAReplyThatIsNotAnObjectThrowsInsteadOfCrashing() {
        XCTAssertThrowsError(try decodeReply(RenderedHTML.self, from: NSNull()))
        XCTAssertThrowsError(try decodeReply(MarkdownBundle.self, from: "text"))
        XCTAssertThrowsError(try decodeReply(RenderedHTML.self, from: Date()))
        XCTAssertEqual(try decodeReply(BundleImage.self, from: ["path": "a.png", "name": "a.png"]), BundleImage(path: "a.png", name: "a.png"))
    }

    func testNativeToWebFixtures() throws {
        let expected: [String: NativeToWeb] = [
            "openDocument": .openDocument(OpenDocument(
                id: cafe, epoch: 3, text: "# Café\n\nShip the panel.\n", profile: .github,
                selection: TextSelection(anchor: 2, head: 6), scrollTop: 120, highlightTerms: ["cafe", "panel"],
                readOnly: "Margin can only edit UTF-8 and UTF-16 files, so this one is open read-only.",
                authorship: [aiSpan]
            )),
            "applyExternalText": .applyExternalText(ApplyExternalText(id: cafe, text: "Edited in vim\n")),
            "flush": .flush,
            "saveReport": .saveReport(SaveReport(epoch: 3, version: 7, outcome: .failed, reason: "The disk is full.")),
            "notice": .notice(Notice(text: "Kept the disk version as Groceries (conflict 2026-10-26 1716).md")),
            "markDeleted": .markDeleted(MarkDeleted(id: cafe)),
            "markRestored": .markRestored(MarkRestored(id: cafe)),
            "closeDocument": .closeDocument(CloseDocument(id: cafe)),
            "noteMoved": .noteMoved(NoteMoved(from: cafe, to: NoteID(relativePath: "Archive/Café.md"))),
            "setMode": .setMode(SetMode(mode: .split)),
            "setSettings": .setSettings(SetSettings(settings: EditorSettings(
                profile: .github, fontFamily: .monospaced, fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: true, editWithoutMarks: true, focusMode: true, typewriter: true, lineHeight: 1.8, paragraphSpacing: 0.5, sqlDialect: .postgresql16,
                region: CalcRegion(locale: "de-DE", timeZone: "Europe/Berlin", decimal: ",", group: "."), calcNotation: false, calcPlaces: 2, textDirection: .rtl, theme: .sepia))),
            "renderHTML": .renderHTML,
            "renderDiagram": .renderDiagram,
            "markdownBundle": .markdownBundle,
            "noteHealth": .noteHealth(NoteHealthReport(id: cafe, issues: [HealthIssue(kind: .missingNote, line: 3, target: "Ghost"), HealthIssue(kind: .missingFile, line: 5, target: "attachments/gone.png", backup: HealthBackup(name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", path: "attachments/gone.png")), HealthIssue(kind: .missingHeading, line: 8, target: "Plan#Pricing")])),
            "insertText": .insertText(InsertText(id: cafe, text: "[[Trip#Packing list]]")),
            "chatText": .chatText(ChatText(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", text: "Four metres")),
            "chatTools": .chatTools(ChatTools(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", tools: [ChatToolRow(server: "fixture", name: "read_tide", readOnly: true), ChatToolRow(server: "fixture", name: "log_visit", readOnly: false)])),
            "chatToolAsk": .chatToolAsk(ChatToolAsk(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_2", server: "fixture", tool: "log_visit", arguments: #"{"note": "North pier"}"#)),
            "chatToolCall": .chatToolCall(ChatToolCall(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_1", server: "fixture", tool: "read_tide", arguments: #"{"pier": "North"}"#, result: "High tide at North is 14:02.", state: .ran)),
            "chatSearch": .chatSearch(ChatSearch(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", query: "pier length", pages: [AIPage(title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier")], problem: "Claude made the five searches a turn allows.")),
            "chatDone": .chatDone(ChatDone(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", finish: AIFinishRow(kind: .done), leftOut: "2 earlier turns did not fit on this Mac and were left out.", notes: ["Harbour/Pier.md", "Tides.md"], sources: [AIPage(title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier")])),
            "backlinks": .backlinks(Backlinks(id: cafe, notes: [BacklinkNote(id: NoteID(relativePath: "Plan.md"), title: "Plan", folder: ""), BacklinkNote(id: NoteID(relativePath: "Projects/Trip.md"), title: "Trip", folder: "Projects")], mentions: [MentionNote(id: NoteID(relativePath: "Notes/Draft.md"), title: "Draft", folder: "Notes", count: 2)])),
            "calcDefinitions": .calcDefinitions(CalcDefinitions(text: "discount = 10%\n1 watermelon = 20 lb\nEUR = 1.09 USD\n")),
            "readBaseFilter": .readBaseFilter(ReadBaseFilter(text: "filters:\n  and:\n    - file.hasTag(\"work\")\n")),
            "renderNote": .renderNote(RenderNote(id: NoteID(relativePath: "Projects/Plan.md"), text: "# Plan\n\nSee [[Draft]].\n")),
            "taggedDocument": .taggedDocument(TaggedDocumentRequest(id: NoteID(relativePath: "Projects/Plan.md"), text: "# Plan\n", css: "h1 { color: #123456; }")),
            "transcript": .transcript(Transcript(id: NoteID(relativePath: "Trip/Pier.md"), path: "attachments/2026-11-14 12.00.00.m4a", markdown: "[00:00] Check the lamps at dusk.")),
            "formatBar": .formatBar(FormatBarIDs(ids: ["editor.heading2", "editor.bold"])),
            "macros": .macros(Macros(list: [MacroRow(name: "Tidy", commands: ["editor.taskItem", "editor.toggleCheckbox"])])),
            "setPlugins": .setPlugins(PluginsMessage(plugins: [
                PluginSpec(name: "wordcount", commands: [.init(id: "count", title: "Count Words")], slash: [.init(id: "stamp", title: "Word Stamp")], blocks: ["chart"]),
                PluginSpec(name: "quiet", commands: [], slash: [], blocks: []),
            ])),
            "commands": .commands(Commands(list: [
                NativeCommand(id: "native.focusSearch", title: "Find Notes", place: .panel, group: "Note", defaultKeys: [KeyChord(key: "l", mods: [.cmd])]),
                NativeCommand(id: "native.exportNote", title: "Export…", place: .panel, group: "Note", defaultKeys: []),
                NativeCommand(id: "search.next", title: "Select the next note", place: .search, group: "Search field", defaultKeys: [KeyChord(key: "ArrowDown", mods: [])], fixed: true),
            ])),
            "bindings": .bindings(Bindings(bindings: ["editor.bold": [KeyChord(key: "j", mods: [.cmd])], "native.newNote": nil])),
            "showAuthorship": .showAuthorship(ShowAuthorship(shown: true)),
            "agentProposals": .agentProposals(AgentProposals(list: [AgentProposal(id: 1, client: "codex", why: "The date moved", path: NoteID(relativePath: "Plan.md"), base: "Ship in May.\n", digest: "dp", text: "Ship in June.\n")])),
            "savedCommands": .savedCommands(SavedCommands(list: [SavedCommandRow(id: "ai.saved.Haiku.md", title: "Make a Haiku"), SavedCommandRow(id: "ai.saved.Bad.md", title: "Bad.md (broken)", problem: "Bad.md has no prompt under its title.")])),
            "ownTheme": .ownTheme(OwnTheme(css: ":root { --surface: rgb(1, 2, 3); }\n")),
            "snippets": .snippets(SnippetsFile(text: "{\"version\": 1, \"snippets\": [{\"name\": \"Signature\", \"trigger\": \"sig\", \"body\": \"Best\"}]}\n")),
            "schemaConfig": .schemaConfig(SnippetsFile(text: "{\"version\": 1, \"naming\": {\"pk\": \"{table}_pkey\"}}\n")),
            "hooks": .hooks(SnippetsFile(text: "{\"save\": \"editor.formatDocument\", \"open\": \"editor.unfoldAll\"}\n")),
            "convertDocument": .convertDocument(ConvertDocument(html: "<h1>Trip</h1>\n<p><u>Bring</u> the map.</p>\n")),
            "planSchemaRename": .planSchemaRename(PlanSchemaRename(kind: .column, table: "users", from: "id", to: "user_key", notes: [
                RenameNote(id: cafe, text: "```sql\nCREATE TABLE users (id uuid);\n```\n"),
                RenameNote(id: NoteID(relativePath: "Orders.md"), text: "```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n"),
            ])),
            "templates": .templates(Templates(list: [TemplateRow(name: "Retro", text: "# $TITLE\n\n${1:What went well}\n"), TemplateRow(name: "Empty", text: "")])),
            "showShortcuts": .showShortcuts,
            "showPalette": .showPalette,
            "setAI": .setAI(SetAI(enabled: true, claude: AIClaudeState(model: "claude-opus-5-5", rates: AIRates(input: 4, output: 20, cacheRead: 0.2), pricesDate: "2026-10-06", promptBytes: 531))),
            "aiText": .aiText(AIText(run: 7, text: "The ")),
            "aiDone": .aiDone(AIDone(run: 7, finish: AIFinishRow(kind: .refused, reason: "Claude declined this text."), usage: AIUsageRow(input: 120, output: 7, cacheRead: 40, cacheWrite: 900))),
            "closePalette": .closePalette,
            "notesChanged": .notesChanged,
            "runCommand": .runCommand(RunCommand(name: "toggleBold")),
        ]
        XCTAssertEqual(try names(in: "native-to-web"), Set(expected.keys))
        for (name, message) in expected.sorted(by: { $0.key < $1.key }) {
            try assertFixture("native-to-web/\(name).json", decodesTo: message)
        }
    }

    func testWebToNativeFixtures() throws {
        let expected: [String: WebToNative] = [
            "ready": .ready(Ready(bundleHash: "a9b6ca1120bb76954ad5bcf7a1d78f6aec728a807dfcfbe656a728b728faafb1")),
            "save": .save(Save(id: cafe, epoch: 3, version: 7, text: "Edited in Margin 📝\n", authorship: [aiSpan, AuthorshipSpan(from: 8, to: 12, quote: "TRES", source: AuthorshipSource(kind: .you))])),
            "openLink": .openLink(OpenLink(href: "https://commonmark.org/help/")),
            "linkMentions": .linkMentions(LinkMentions(id: NoteID(relativePath: "Plan.md"), epoch: 3, note: NoteID(relativePath: "Notes/Draft.md"))),
            "openWikiLink": .openWikiLink(OpenWikiLink(target: "Groceries", create: true)),
            "pasteImage": .pasteImage(PasteImage(mime: "image/png", base64: "iVBORw0KGgo=")),
            "mergeNote": .mergeNote(MergeNote(id: NoteID(relativePath: "Notes/Harbour.md"), epoch: 3, into: NoteID(relativePath: "Plan.md"))),
            "moveSection": .moveSection(MoveSection(id: NoteID(relativePath: "Notes/Harbour.md"), epoch: 3, text: "# Harbour\n\n## Sizes\n\nForty.\n", from: 11, to: 28, body: "# Sizes\n\nForty.\n", headings: ["Sizes"])),
            "renameHeading": .renameHeading(RenameHeading(id: NoteID(relativePath: "Journal/Café.md"), epoch: 3, text: "# Goals 📝\nsee [[#Goals 📝]]\n", from: 2, to: 10)),
            "renameSchemaName": .renameSchemaName(RenameSchemaName(id: cafe, epoch: 3, text: "```sql\nCREATE TABLE users (id uuid);\n```\n", kind: .table, table: "users", from: "users", to: "people")),
            "perf": .perf(Perf(name: "keystroke", ms: 3.25)),
            "listNotes": .listNotes,
            "listTasks": .listTasks,
            "readAgentFiles": .readAgentFiles,
            "showAgentFile": .showAgentFile(ShowAgentFile(path: ".claude/agents/reviewer.md")),
            "listLayouts": .listLayouts,
            "listWorkspaces": .listWorkspaces,
            "runCode": .runCode(RunCode(run: 3, language: "python", text: "print(6 * 7)\n")),
            "listRepositories": .listRepositories,
            "listAffected": .listAffected,
            "openAffected": .openAffected(OpenAffected(id: "Plan.md", line: 4, text: "```ts origin=api/src/gone.ts#L1-L2 sha=6c516cfc306e")),
            "pickRepoFile": .pickRepoFile(PickRepoFile(repository: "api")),
            "readRepoLines": .readRepoLines(ReadRepoLines(repository: "api", path: "src/user.ts", from: 2, to: 3)),
            "stopCode": .stopCode(StopCode(run: 3)),
            "switchWorkspace": .switchWorkspace(SwitchWorkspace(path: "/Users/someone/Work")),
            "saveLayout": .saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md", "Trip/Plan.md"], current: 1, reference: "Draft.md")),
            "loadLayout": .loadLayout(LoadLayout(name: "Writing")),
            "deleteLayout": .deleteLayout(DeleteLayout(name: "Writing")),
            "chatToolAnswer": .chatToolAnswer(ChatToolAnswer(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_2", allow: true)),
            "chatClose": .chatClose(ChatClose(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11")),
            "chatSend": .chatSend(ChatSend(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", note: cafe, text: "Forty metres from the wall to the last post.\n", question: "How deep is the harbour?", adds: ["Harbour/", "Journal/Tides.md"], webSearch: true, passages: [ChatPassageRef(note: "Harbour/Pier.md", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9)], count: true, notes: true)),
            "chatAdd": .chatAdd(ChatAdd(paths: ["Harbour/", "Journal/Private.md"])),
            "chatFind": .chatFind(ChatFind(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", question: "And when was it built?", excluding: ["Harbour/Pier.md"])),
            "chatList": .chatList,
            "chatOpen": .chatOpen(ChatOpen(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11")),
            "chatSave": .chatSave(ChatSave(chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11")),
            "recognizeText": .recognizeText(RecognizeTextRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "attachments/Pier%20scan.png")),
            "imageToDescribe": .imageToDescribe(ImageRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "attachments/lamp.png")),
            "aiComplete": .aiComplete(AICompleteRequest(id: NoteID(relativePath: "Pier.md"), text: "The pier runs forty", heading: "Pier")),
            "describeImage": .describeImage(ImageRequest(id: NoteID(relativePath: "Trip/Pier.md"), path: "attachments/lamp.png")),
            "caretSection": .caretSection(CaretSection(id: cafe, text: "## Packing\n\nTwo bags and the map from the café.\n")),
            "exportSection": .exportSection(ExportSection(id: NoteID(relativePath: "Plan.md"), text: "# Light\n\nBright ![](img/p.png).\n", bundle: MarkdownBundle(title: "Light", text: "# Light\n\nBright ![](attachments/p.png).\n", images: [BundleImage(path: "img/p.png", name: "p.png")]))),
            "listSnapshots": .listSnapshots(ListSnapshots(id: NoteID(relativePath: "Projects/Plan.md"))),
            "readEditorConfigs": .readEditorConfigs(ReadEditorConfigs(id: NoteID(relativePath: "Trip/Code.md"))),
            "readProjectFile": .readProjectFile(ReadProjectFile(id: NoteID(relativePath: "Trip/Pier.md"), path: "./post.schema.yaml")),
            "readValeFiles": .readValeFiles(ReadValeFiles(id: NoteID(relativePath: "Trip/Pier.md"))),
            "listBackups": .listBackups,
            "listBackupNotes": .listBackupNotes(ListBackupNotes(name: "2026-11-14 10.30.00")),
            "restoreFromBackup": .restoreFromBackup(RestoreFromBackup(name: "2026-11-14 10.30.00", path: "Projects/Plan.md")),
            "showBackup": .showBackup(ShowBackup(name: "2026-11-14 10.30.00")),
            "readSnapshot": .readSnapshot(ReadSnapshot(id: NoteID(relativePath: "Projects/Plan.md"), name: "2026-11-13 10.42.00.md")),
            "openTask": .openTask(OpenTask(id: NoteID(relativePath: "Projects/Plan.md"), line: 12, text: "Call the pier office")),
            "readClipboard": .readClipboard,
            "aiPrepare": .aiPrepare,
            "aiDependsRead": .aiDependsRead,
            "agentDone": .agentDone(AgentDone(ids: [1, 2])),
            "aiAskRead": .aiAskRead(AskRead(question: "What are the tiers?")),
            "queryTarget": .queryTarget(QueryTargetRead(connection: "staging")),
            "importSchema": .importSchema(ImportSchema(connection: "staging")),
            "evaluateBase": .evaluateBase(EvaluateBase(filter: .and([.test(#"file.hasTag("work")"#), .not([.test(#"status == "done""#)])]), columns: ["file.name", "status"])),
            "openNote": .openNote(OpenNote(id: "Projects/Plan.md")),
            "newNoteFromTemplate": .newNoteFromTemplate(NewNoteFromTemplate(template: "Meeting notes")),
            "newBlankNote": .newBlankNote,
            "readNote": .readNote(ReadNote(id: NoteID(relativePath: "Projects/Plan.md"))),
            "peekNote": .peekNote(ReadNote(id: NoteID(relativePath: "Projects/Plan.md"))),
            "peekLink": .peekLink(PeekLink(wikilink: true, target: "Plan#Light")),
            "writeNote": .writeNote(WriteNote(id: NoteID(relativePath: "Projects/Plan.md"), digest: "abc123", text: "---\nstatus: done\n---\n")),
            "saveMacro": .saveMacro(SaveMacro(commands: ["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"])),
            "undoNoteWrite": .undoNoteWrite(UndoNoteWrite(edit: 7, redo: false)),
            "runQuery": .runQuery(RunQuery(connection: "staging", sql: "SELECT 1", confirmed: false)),
            "cancelQuery": .cancelQuery(CancelQuery(connection: "staging")),
            "showMode": .showMode(SetMode(mode: .edit)),
            "copyText": .copyText(CopyText(text: "a,b\r\n")),
            "aiAcrossRead": .aiAcrossRead(AcrossRead(ids: [NoteID(relativePath: "A.md"), cafe])),
            "aiAcrossApply": .aiAcrossApply(AcrossApply(edits: [AcrossEdit(id: NoteID(relativePath: "A.md"), digest: "abc123", text: "Apex ships\n", authorship: [AuthorshipSpan(from: 0, to: 4, quote: "Apex", source: AuthorshipSource(kind: .ai, provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z"))])])),
            "aiAcrossUndo": .aiAcrossUndo,
            "paletteClosed": .paletteClosed(PaletteClosed(ran: .native, id: "native.newNote")),
            "aiRun": .aiRun(AIRun(run: 7, command: "ai.translate", scope: .selection, text: "teh note", detail: "French", note: NoteID(relativePath: "A.md"))),
            "aiCancel": .aiCancel(AICancel(run: 7)),
        ]
        XCTAssertEqual(try names(in: "web-to-native"), Set(expected.keys))
        for (name, message) in expected.sorted(by: { $0.key < $1.key }) {
            try assertFixture("web-to-native/\(name).json", decodesTo: message)
        }
    }

    func testReplyFixtures() throws {
        XCTAssertEqual(try names(in: "replies"), ["aiAcrossRead", "aiAcrossResult", "aiAskRead", "aiComplete", "aiDependsRead", "aiPrepare", "aiPrepare-refused", "applyExternalText", "applyExternalText-refused", "bindings", "chatAdd", "chatFind", "chatList", "chatOpen", "chatSave", "chatSave-problem", "convertDocument", "describeImage", "describeImage-problem", "evaluateBase", "evaluateBase-unreadable", "flush", "flush-empty", "imageToDescribe", "imageToDescribe-problem", "importSchema", "importSchema-failed", "listAffected", "listBackupNotes", "listBackupNotes-unknown", "listBackups", "listLayouts", "listNotes", "listRepositories", "listSnapshots", "listTasks", "listWorkspaces", "loadLayout", "loadLayout-problem", "markdownBundle", "moveSection", "pasteImage", "peekLink", "peekLink-missing", "peekNote", "peekNote-gone", "pickRepoFile", "pickRepoFile-cancelled", "planSchemaRename", "queryTarget", "queryTarget-missing", "queryTarget-problem", "readAgentFiles", "readBaseFilter", "readBaseFilter-every", "readBaseFilter-problem", "readClipboard", "readEditorConfigs", "readNote", "readNote-refused", "readProjectFile", "readProjectFile-missing", "readProjectFile-refused", "readRepoLines", "readRepoLines-problem", "readValeFiles", "readValeFiles-missing", "recognizeText", "recognizeText-problem", "renameHeading", "renameSchemaName", "renderDiagram", "renderHTML", "restoreFromBackup", "restoreFromBackup-failed", "runCode", "runCode-problem", "runCode-stopped", "runQuery", "runQuery-failed", "save", "save-failed", "saveLayout", "saveMacro", "saveMacro-cancelled", "saveMacro-refused", "switchWorkspace", "switchWorkspace-problem", "taggedDocument", "writeNote", "writeNote-refused"])
        try assertFixture("replies/markdownBundle.json", decodesTo: MarkdownBundle(title: "Trip", text: "# Trip\n\n![map](attachments/map.png)\n![[attachments/beach day.png|300]]\n", images: [
            BundleImage(path: "Journal/map.png", name: "map.png"), BundleImage(path: "photos/beach day.png", name: "beach day.png"),
        ]))
        try assertFixture("replies/renderHTML.json", decodesTo: RenderedHTML(title: "Café", html: "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Café</title></head><body><article class=\"preview\"><h1>Café</h1></article></body></html>", text: "# Café\n\n```calc\nrent = $1,850\nrent * 2 | $3,700.00\n```\n"))
        try assertFixture("replies/renderDiagram.json", decodesTo: RenderedDiagram(name: "Café diagram", svg: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"120.5\" height=\"80\" viewBox=\"0 0 120.5 80\"><rect width=\"120.5\" height=\"80\" fill=\"#eee\"/></svg>", width: 120.5, height: 80))
        try assertFixture("replies/listNotes.json", decodesTo: NoteListResult(ids: [NoteID(relativePath: "Groceries.md"), cafe]))
        try assertFixture("replies/readClipboard.json", decodesTo: ClipboardResult(text: "copied in Safari\n"))
        try assertFixture("replies/chatAdd.json", decodesTo: ChatAdded(rows: [
            ChatAddition(path: "Harbour/", words: 412, notes: 3, keptOut: 1),
            ChatAddition(path: "Journal/Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI."),
            ChatAddition(path: "Journal/", words: 6000, notes: 140, keptOut: 0, searched: true),
        ]))
        try assertFixture("replies/chatFind.json", decodesTo: ChatFound(passages: [
            ChatPassage(note: "Harbour/Pier.md", heading: "Pier", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9),
            ChatPassage(note: "Harbour.md", heading: nil, hash: "92c411a317272a4cede969cc1f395c19f64cb2f83225f9a27ef58fbff60d6741", words: 7),
        ], count: "Counted from the index: 2 notes AI may read match recipes and tested.", reads: ChatReads(rounds: 5, words: 8000)))
        try assertFixture("replies/chatList.json", decodesTo: ChatList(chats: [ChatEntry(id: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", title: "How deep is the harbour?")]))
        try assertFixture("replies/chatOpen.json", decodesTo: ChatOpened(turns: [ChatTurn(role: .user, text: "How deep is the harbour?"), ChatTurn(role: .assistant, text: "Four metres.", notes: ["Harbour/Pier.md"], sources: [AIPage(title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier")])]))
        try assertFixture("replies/chatSave.json", decodesTo: ChatSaved(title: "How deep is the harbour?"))
        let body = BlockStyle(font: "Palatino", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 12.75, align: "left")
        try assertFixture("replies/taggedDocument.json", decodesTo: TaggedDocument(title: "Harbour", lang: "en-GB", blocks: [
            .text(role: "H1", runs: [TaggedRun(text: "Harbour notes")], style: BlockStyle(font: "Georgia", size: 23.565001, weight: 600, italic: false, color: "#123456", lineHeight: 29.456251, before: 0, after: 11.78125, align: "left"), lang: nil),
            .text(role: "P", runs: [TaggedRun(text: "The "), TaggedRun(text: "pier", bold: true), TaggedRun(text: " runs "), TaggedRun(text: "forty metres", link: "https://example.com"), TaggedRun(text: ".")], style: body, lang: nil),
            .list(ordered: false, items: [TaggedListItem(label: "•", blocks: [.text(role: "P", runs: [TaggedRun(text: "Lamps")], style: BlockStyle(font: "Palatino", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, before: 0, after: 0, align: "left"), lang: nil)])], style: body),
            .figure(src: "margin-file://Trip/map.png", alt: "A map of the pier", caption: [TaggedRun(text: "The north pier")], style: body),
            .rule,
        ]))
        try assertFixture("replies/recognizeText.json", decodesTo: TextRecognized(markdown: "**Harbour notes**\n\n- Check the lamps\n- Count the posts"))
        try assertFixture("replies/recognizeText-problem.json", decodesTo: TextRecognized(problem: "Recognize Text reads images and PDFs."))
        try assertFixture("replies/imageToDescribe.json", decodesTo: ImageToDescribe(name: "lamp.png", bytes: 48213, tokens: 20))
        try assertFixture("replies/aiComplete.json", decodesTo: AICompletion(text: " metres from the wall."))
        try assertFixture("replies/imageToDescribe-problem.json", decodesTo: ImageToDescribe(problem: "Describe Image needs Claude. Choose Claude in Settings, AI."))
        try assertFixture("replies/describeImage.json", decodesTo: ImageDescribed(alt: "A brass lamp on the north pier", caption: "The north lamp at dusk"))
        try assertFixture("replies/describeImage-problem.json", decodesTo: ImageDescribed(problem: "Claude is busy. Try again soon."))
        try assertFixture("replies/chatSave-problem.json", decodesTo: ChatSaved(problem: "This chat has no turns to save yet."))
        try assertFixture("replies/queryTarget.json", decodesTo: QueryTargetReply(target: QueryTargetInfo(name: "staging", engine: .sqlite, environment: .production, allowWrites: true)))
        try assertFixture("replies/queryTarget-missing.json", decodesTo: QueryTargetReply())
        try assertFixture("replies/queryTarget-problem.json", decodesTo: QueryTargetReply(problem: "Margin cannot read connections.json, so it does not know staging. Settings, under Databases, says why."))
        try assertFixture("replies/runQuery.json", decodesTo: QueryReply(columns: ["id", "title"], rows: [["1", "First"], ["2", nil]]))
        try assertFixture("replies/runQuery-failed.json", decodesTo: QueryReply(failure: "no such table: nowhere"))
        try assertFixture("replies/importSchema.json", decodesTo: SchemaReply(sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT);\n", engine: .sqlite))
        try assertFixture("replies/importSchema-failed.json", decodesTo: SchemaReply(failure: "No connection named staging on this Mac."))
        try assertFixture("replies/evaluateBase.json", decodesTo: BaseRows(rows: [BaseRow(id: "Projects/Plan.md", values: ["file.name": .text("Plan"), "priority": .number(2)])]))
        try assertFixture("replies/evaluateBase-unreadable.json", decodesTo: BaseRows(unreadable: ["now() > 1"]))
        try assertFixture("replies/readBaseFilter.json", decodesTo: BaseFilterReply(filter: .and([.test(#"file.hasTag("work")"#)])))
        try assertFixture("replies/readBaseFilter-every.json", decodesTo: BaseFilterReply())
        try assertFixture("replies/readBaseFilter-problem.json", decodesTo: BaseFilterReply(problem: "This base does not parse: deficient indentation (2:1)"))
        try assertFixture("replies/readNote.json", decodesTo: NoteRead(text: "---\nstatus: draft\n---\n", digest: "abc123"))
        try assertFixture("replies/peekNote.json", decodesTo: NotePeek(text: "# Plan\n\nShip the pier.\n"))
        try assertFixture("replies/peekNote-gone.json", decodesTo: NotePeek(problem: "Projects/Plan.md is no longer in the notes folder."))
        try assertFixture("replies/peekLink.json", decodesTo: LinkPeek(id: NoteID(relativePath: "Plan.md"), title: "Plan", text: "# Plan\n\n## Light\n\nBright.\n", heading: "Light"))
        try assertFixture("replies/peekLink-missing.json", decodesTo: LinkPeek(problem: "No note is named Gone."))
        try assertFixture("replies/listBackups.json", decodesTo: BackupList(backups: [BackupItem(name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", files: 412)]))
        try assertFixture("replies/listBackupNotes.json", decodesTo: BackupNotes(notes: [BackupNote(path: "Projects/Plan.md", state: .changed), BackupNote(path: "Gone.md", state: .gone)]))
        try assertFixture("replies/listBackupNotes-unknown.json", decodesTo: BackupNotes(problem: "Margin has no such backup."))
        try assertFixture("replies/restoreFromBackup.json", decodesTo: BackupRestored(said: "Restored Gone.md.", failed: false))
        try assertFixture("replies/restoreFromBackup-failed.json", decodesTo: BackupRestored(said: "Margin has no such backup.", failed: true))
        try assertFixture("replies/readEditorConfigs.json", decodesTo: EditorConfigs(files: [FoundEditorConfig(text: "[*.go]\nindent_style = tab\n", folder: ""), FoundEditorConfig(text: "root = true\n[*]\nindent_size = 2\n", folder: "Notes/Trip")], prettier: FoundPrettierConfig(name: ".prettierrc", text: "semi: false\n", folder: "Trip")))
        try assertFixture("replies/readProjectFile.json", decodesTo: ProjectFile(text: "type: object\nrequired: [title]\n"))
        try assertFixture("replies/readProjectFile-missing.json", decodesTo: ProjectFile(missing: true))
        try assertFixture("replies/readProjectFile-refused.json", decodesTo: ProjectFile(problem: "Margin reads only files inside the notes folder."))
        try assertFixture("replies/readValeFiles.json", decodesTo: ValeFiles(ini: ValeIniFile(text: "StylesPath = styles\n[*.md]\nBasedOnStyles = House\n", path: "Trip/Pier.md"), files: [ValeFile(path: "House/Hedges.yml", text: "extends: existence\n")]))
        try assertFixture("replies/readValeFiles-missing.json", decodesTo: ValeFiles(missing: true))
        try assertFixture("replies/listLayouts.json", decodesTo: LayoutList(layouts: [LayoutEntry(name: "Reading", tabs: 1, mode: .preview), LayoutEntry(name: "Writing", tabs: 2, mode: .split)]))
        try assertFixture("replies/saveLayout.json", decodesTo: LayoutSaved(replaced: true))
        try assertFixture("replies/listWorkspaces.json", decodesTo: WorkspaceList(workspaces: [
            WorkspaceEntry(path: "/Users/someone/Notes", name: "Notes", place: "~/Notes", missing: false, current: true),
            WorkspaceEntry(path: "/Volumes/Stick/Notes", name: "Stick", place: "/Volumes/Stick/Notes", missing: true, current: false),
        ]))
        try assertFixture("replies/switchWorkspace.json", decodesTo: WorkspaceSwitched())
        try assertFixture("replies/listRepositories.json", decodesTo: RepositoryList(repositories: [RepositoryEntry(name: "api"), RepositoryEntry(name: "web")]))
        try assertFixture("replies/listAffected.json", decodesTo: AffectedDocs(rows: [
            AffectedRow(note: "Docs/API.md", title: "API", line: 3, kind: .changed, origin: "api/src/user.ts#L2-L3", source: "```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e"),
            AffectedRow(note: "Plan.md", title: "Plan", line: 9, kind: .link, origin: "api/src/old.ts", source: "See [old](repo:api/src/old.ts)."),
        ]))
        try assertFixture("replies/pickRepoFile.json", decodesTo: RepoFilePicked(path: "src/user.ts"))
        try assertFixture("replies/pickRepoFile-cancelled.json", decodesTo: RepoFilePicked())
        try assertFixture("replies/readRepoLines.json", decodesTo: RepoLines(text: "b\nc", sha: "6c516cfc306e"))
        try assertFixture("replies/readRepoLines-problem.json", decodesTo: RepoLines(problem: "src/user.ts has 4 lines."))
        try assertFixture("replies/runCode.json", decodesTo: CodeReply(stdout: "42\n", stderr: "", status: 0, stdoutCut: false, stderrCut: false, ms: 84))
        try assertFixture("replies/runCode-stopped.json", decodesTo: CodeReply(stdout: "", stderr: "", stopped: .clock, stdoutCut: false, stderrCut: false, ms: 10012))
        try assertFixture("replies/runCode-problem.json", decodesTo: CodeReply(problem: "Python needs the Command Line Tools. Run xcode-select --install in Terminal."))
        try assertFixture("replies/switchWorkspace-problem.json", decodesTo: WorkspaceSwitched(problem: "Margin can't find Stick. Connect its drive, or remove it in Settings."))
        try assertFixture("replies/loadLayout.json", decodesTo: PageLayout(tabs: ["Pier.md", "Trip/Plan.md"], current: 1, reference: "Draft.md"))
        try assertFixture("replies/loadLayout-problem.json", decodesTo: PageLayout(problem: "No layout is saved as Writing."))
        try assertFixture("replies/readAgentFiles.json", decodesTo: AgentFileList(files: [AgentFile(path: ".claude/rules/api.md", text: "---\npaths: src/**\n---\n")], tooBig: ["big/AGENTS.md"]))
        try assertFixture("replies/listSnapshots.json", decodesTo: SnapshotList(snapshots: [SnapshotItem(name: "2026-11-13 10.42.00.md", at: "2026-11-13T10:42:00Z"), SnapshotItem(name: "2026-11-12 18.03.00.md", at: "2026-11-12T18:03:00Z")]))
        try assertFixture("replies/listTasks.json", decodesTo: TaskList(notes: [TaskNote(id: NoteID(relativePath: "Projects/Plan.md"), title: "Plan", folder: "Projects", tasks: [TaskItem(line: 5, text: "Call the pier office", heading: "This week"), TaskItem(line: 9, text: "Book the hall")])], more: 2))
        try assertFixture("replies/readNote-refused.json", decodesTo: NoteRead(problem: "Margin could not read Projects/Plan.md."))
        try assertFixture("replies/writeNote.json", decodesTo: NoteWritten(edit: 7))
        try assertFixture("replies/saveMacro.json", decodesTo: MacroSaved(name: "Tidy"))
        try assertFixture("replies/saveMacro-refused.json", decodesTo: MacroSaved(problem: "A macro named Tidy is already in this notes folder."))
        try assertFixture("replies/saveMacro-cancelled.json", decodesTo: MacroSaved())
        try assertFixture("replies/writeNote-refused.json", decodesTo: NoteWritten(problem: "Projects/Plan.md changed on disk, so Margin left it alone."))
        try assertFixture("replies/aiDependsRead.json", decodesTo: DependsRows(rows: [DependsRow(id: NoteID(relativePath: "Plan.md"), target: "Spec", dependency: NoteID(relativePath: "Spec.md"), state: .changed), DependsRow(id: NoteID(relativePath: "Old.md"), target: "Gone", state: .missing)]))
        try assertFixture("replies/aiAskRead.json", decodesTo: AskNotes(passages: [AskPassage(id: NoteID(relativePath: "Plan.md"), heading: "Pricing", text: "## Pricing\n\nTiers start at 9."), AskPassage(id: NoteID(relativePath: "Team.md"), text: "Ada writes.")], context: [AIPreparedContext(title: "Project instructions", words: 3, bytes: 21)]))
        try assertFixture("replies/aiAcrossRead.json", decodesTo: AcrossNotes(notes: [AcrossNote(id: NoteID(relativePath: "A.md"), text: "Acme\n", digest: "abc123"), AcrossNote(id: NoteID(relativePath: "Private/B.md"), problem: "Private is kept out of AI by .margin/ai.json.")], context: [AIPreparedContext(title: "Project instructions", words: 3, bytes: 21)]))
        try assertFixture("replies/aiAcrossResult.json", decodesTo: AcrossResult(applied: [NoteID(relativePath: "A.md")], held: [AcrossHeld(id: NoteID(relativePath: "B.md"), reason: "B.md changed on disk, so Margin left it alone.")]))
        try assertFixture("replies/aiPrepare.json", decodesTo: AIPrepared(context: [AIPreparedContext(title: "Project instructions", words: 40, bytes: 240)]))
        try assertFixture("replies/aiPrepare-refused.json", decodesTo: AIPrepared(refusal: "Private is kept out of AI by .margin/ai.json.", context: []))
        let cmdJ = KeyChord(key: "j", mods: [.cmd])
        let down = KeyChord(key: "ArrowDown", mods: [])
        try assertFixture("replies/bindings.json", decodesTo: ResolvedKeys(
            commands: [
                ResolvedCommand(id: "native.newNote", title: "New Note", place: .panel, group: "Note", keys: [], defaultKeys: [KeyChord(key: "n", mods: [.cmd])]),
                ResolvedCommand(id: "search.next", title: "Select the next note", place: .search, group: "Search field", keys: [down], defaultKeys: [down], fixed: true),
                ResolvedCommand(id: "editor.bold", title: "Bold", place: .editor, group: "Format", keys: [cmdJ], defaultKeys: [KeyChord(key: "b", mods: [.cmd])]),
            ],
            conflicts: [KeyConflict(chord: cmdJ, ids: ["editor.bold", "editor.italic"])],
            textSystem: [TextSystemLoss(chord: KeyChord(key: "ArrowLeft", mods: [.cmd]), id: "editor.link")]
        ))
        try assertFixture("replies/applyExternalText.json", decodesTo: ApplyResult(applied: true))
        try assertFixture("replies/applyExternalText-refused.json", decodesTo: ApplyResult(applied: false, reason: .unsaved))
        try assertFixture("replies/flush.json", decodesTo: FlushResult(id: cafe, epoch: 3, version: 7, text: "Edited in Margin 📝\n", authorship: [aiSpan]))
        try assertFixture("replies/pasteImage.json", decodesTo: PasteImageResult(relativePath: "attachments/2026-10-25 14.20.03.png"))
        try assertFixture("replies/moveSection.json", decodesTo: HeadingRenamed(edits: [HeadingRewrite.Edit(from: 11, to: 28, insert: "[[Sizes]]\n")]))
        try assertFixture("replies/renameHeading.json", decodesTo: HeadingRenamed(edits: [HeadingRewrite.Edit(from: 2, to: 10, insert: "Aims"), HeadingRewrite.Edit(from: 18, to: 26, insert: "Aims")]))
        try assertFixture("replies/renameSchemaName.json", decodesTo: SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        try assertFixture("replies/convertDocument.json", decodesTo: ConvertedDocument(markdown: "# Trip\n\nBring the map.", losses: [ImportLoss(kind: .underline, places: 1)]))
        try assertFixture("replies/planSchemaRename.json", decodesTo: SchemaRenamePlan(edits: [
            NoteRenameEdits(id: cafe, changes: [HeadingRewrite.Edit(from: 27, to: 29, insert: "user_key")], count: 1),
            NoteRenameEdits(id: NoteID(relativePath: "Orders.md"), changes: [HeadingRewrite.Edit(from: 59, to: 61, insert: "user_key")], count: 1),
        ]))
        try assertFixture("replies/save.json", decodesTo: SaveResult(outcome: .written))
        try assertFixture("replies/save-failed.json", decodesTo: SaveResult(outcome: .failed, reason: "The disk is full."))
        let empty = try Data(contentsOf: fixtures.appendingPathComponent("replies/flush-empty.json"))
        XCTAssertNil(try JSONDecoder().decode(FlushResult?.self, from: empty))
    }

    func testUnknownTypeIsRejected() {
        let json = Data(#"{"type":"launch"}"#.utf8)
        XCTAssertThrowsError(try JSONDecoder().decode(WebToNative.self, from: json))
    }
}
