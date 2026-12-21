import XCTest
@testable import Margin

/// M41.8: Transcribe Audio… copies the recording into the attachments folder, has the page link it,
/// makes sure the language's model is here, and lands the transcript below the link.
@MainActor
final class TranscribeAudioTests: XCTestCase {
    private var base: URL!
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let english = Locale(identifier: "en_US")
    private let path = "attachments/2026-11-14 12.00.00.m4a"
    private let pier = NoteID(relativePath: "Trip/Pier.md")

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("TranscribeAudioTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        try Data("# Pier\n".utf8).write(to: root.appendingPathComponent("Trip/Pier.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.now = { DateComponents(calendar: .current, year: 2026, month: 11, day: 14, hour: 12).date ?? .distantPast }
        model.speechModels = SpeechModels(supported: { _ in true }, installed: { _ in true }, install: { _, _ in })
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func recording(_ words: String) throws -> URL {
        let file = base.appendingPathComponent("Harbour.m4a")
        try AudioTranscriptTests.say(words, to: file)
        return file
    }

    private var said: [NativeToWeb] {
        editor.sent.filter {
            switch $0 {
            case .runCommand(let command): command.name == "insertAudio"
            case .transcript, .notice: true
            default: false
            }
        }
    }

    func testTheRecordingIsCopiedLinkedAndTranscribedBelowItsLink() async throws {
        let source = try recording("The pier runs forty metres from the wall. Check the lamps at dusk. [[slnc 3000]] Low water is at six.")
        try await model.transcribeAudio(from: source, locale: english)
        XCTAssertEqual(said, [
            .runCommand(RunCommand(name: "insertAudio", text: path)),
            .transcript(Transcript(id: pier, path: path, markdown: "[00:00] The pier runs 40 meters from the wall. Check the lamps at dusk.\n\n[00:08] Low water is at 6.")),
        ])
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent(path)), try Data(contentsOf: source))
    }

    /// A language whose model is not here yet is downloaded first, its progress shown as it goes.
    func testAModelNotYetHereIsDownloadedWithItsProgressShownFirst() async throws {
        let asked = LockedList<String>()
        model.speechModels = SpeechModels(supported: { _ in true }, installed: { _ in false }, install: { locale, progress in
            asked.append(locale.identifier)
            progress(0.25)
            progress(0.251)
            progress(1)
        })
        let source = try recording("Check the lamps at dusk.")
        try await model.transcribeAudio(from: source, locale: english)
        XCTAssertEqual(asked.items, ["en_US"])
        XCTAssertEqual(said, [
            .runCommand(RunCommand(name: "insertAudio", text: path)),
            .notice(Notice(text: "Downloading the speech model for English (United States), 25%.")),
            .notice(Notice(text: "Downloading the speech model for English (United States), 100%.")),
            .transcript(Transcript(id: pier, path: path, markdown: "[00:00] Check the lamps at dusk.")),
        ])
    }

    func testWhatCannotBeTranscribedSaysWhyAndCopiesNothingBeforeItIsKnown() async throws {
        let text = base.appendingPathComponent("Notes.txt")
        try Data("not audio".utf8).write(to: text)
        await assertProblem("Margin transcribes M4A, MP3, WAV, AIFF and CAF files.") { try await self.model.transcribeAudio(from: text, locale: self.english) }
        model.speechModels = SpeechModels(supported: { _ in false }, installed: { _ in false }, install: { _, _ in })
        let source = try recording("Check the lamps at dusk.")
        await assertProblem("Margin cannot transcribe French (France) on this Mac.") { try await self.model.transcribeAudio(from: source, locale: Locale(identifier: "fr_FR")) }
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("attachments").path))
        XCTAssertEqual(said, [])
        model.speechModels = SpeechModels(supported: { _ in true }, installed: { _ in true }, install: { _, _ in })
        let silence = try recording("[[slnc 1500]]")
        await assertProblem("Margin heard no words in 2026-11-14 12.00.00.m4a.") { try await self.model.transcribeAudio(from: silence, locale: self.english) }
        XCTAssertEqual(said, [.runCommand(RunCommand(name: "insertAudio", text: path))], "the recording stays linked")
    }

    private func assertProblem(_ sentence: String, file: StaticString = #filePath, line: UInt = #line, _ run: () async throws -> Void) async {
        do {
            try await run()
            XCTFail("no problem", file: file, line: line)
        } catch {
            XCTAssertEqual(error.localizedDescription, sentence, file: file, line: line)
        }
    }
}
