import Security
import XCTest
@testable import Margin

/// M41.10: Record Audio records into a temp file while the editor header shows the time and a stop
/// button, then hands the recording to Transcribe Audio…'s copy, link and transcript. A stand-in
/// takes the microphone's place: it writes a recording `say` made when it is stopped.
@MainActor
final class RecordAudioTests: XCTestCase {
    private var base: URL!
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var recorder: StandInRecorder!
    private let english = Locale(identifier: "en_US")
    private let path = "attachments/2026-11-14 12.00.00.m4a"

    final class StandInRecorder: AudioRecording {
        let source: URL
        var started: [URL] = []
        var stops = 0
        init(source: URL) { self.source = source }
        func start(to file: URL) throws { started.append(file) }
        func stop() throws {
            stops += 1
            guard let file = started.last else { return }
            try FileManager.default.copyItem(at: source, to: file)
        }
    }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("RecordAudioTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Harbour meeting\n".utf8).write(to: root.appendingPathComponent("Meeting.md"))
        let said = base.appendingPathComponent("said.m4a")
        try AudioTranscriptTests.say("Check the lamps at dusk.", to: said)
        recorder = StandInRecorder(source: said)
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.now = { DateComponents(calendar: .current, year: 2026, month: 11, day: 14, hour: 12).date ?? .distantPast }
        model.speechModels = SpeechModels(supported: { _ in true }, installed: { _ in true }, install: { _, _ in })
        model.microphone = { true }
        let stand = recorder!
        model.makeRecorder = { stand }
        model.recordings = base.appendingPathComponent("Recordings")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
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

    func testARecordingIsLinkedAndTranscribedWhenItStopsAndItsTempFileGoes() async throws {
        var shown: [Date?] = []
        model.onRecording = { shown.append($0) }
        try await model.startRecording()
        XCTAssertEqual(recorder.started.map(\.lastPathComponent), ["Recording.m4a"])
        XCTAssertEqual(model.recordingSince, model.now())
        XCTAssertEqual(shown, [model.now()])
        XCTAssertEqual(said, [], "nothing is linked while it records")
        try await model.stopRecording(locale: english)
        XCTAssertEqual(recorder.stops, 1)
        XCTAssertNil(model.recordingSince)
        XCTAssertEqual(shown, [model.now(), nil])
        XCTAssertEqual(said, [
            .runCommand(RunCommand(name: "insertAudio", text: path)),
            .transcript(Transcript(id: NoteID(relativePath: "Meeting.md"), path: path, markdown: "[00:00] Check the lamps at dusk.")),
        ])
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: model.recordings.path), [], "the temp recording is gone once it is copied")
    }

    func testNothingRecordsWithoutTheMicrophoneOrTwice() async throws {
        model.microphone = { false }
        await assertProblem("Margin cannot hear the microphone. Turn Margin on in System Settings, Privacy & Security, Microphone.") { try await self.model.startRecording() }
        XCTAssertEqual(recorder.started, [])
        XCTAssertNil(model.recordingSince)
        await assertProblem("Margin is not recording.") { try await self.model.stopRecording(locale: self.english) }
        model.microphone = { true }
        try await model.startRecording()
        await assertProblem("Margin is already recording.") { try await self.model.startRecording() }
        XCTAssertEqual(recorder.started.count, 1)
    }

    /// The header's clock: minutes and seconds, and hours once there are any.
    func testTheElapsedTimeReadsAsAClock() {
        XCTAssertEqual(EditorHeader.elapsed(0), "0:00")
        XCTAssertEqual(EditorHeader.elapsed(65.9), "1:05")
        XCTAssertEqual(EditorHeader.elapsed(3723), "1:02:03")
    }

    /// The header shows the dot, the clock and Stop only while Margin records.
    func testTheHeaderShowsTheRecordingOnlyWhileItRuns() {
        let header = EditorHeader()
        XCTAssertTrue(header.recording.isHidden)
        header.showRecording(since: Date(timeIntervalSinceNow: -65), now: Date())
        XCTAssertFalse(header.recording.isHidden)
        XCTAssertEqual(header.recordingTime.stringValue, "1:05")
        XCTAssertEqual(header.stopRecording.title, "Stop")
        header.showRecording(since: nil, now: Date())
        XCTAssertTrue(header.recording.isHidden)
    }

    /// The app says why it asks for the microphone, and the hardened runtime lets it record.
    func testTheAppMayAskForTheMicrophone() throws {
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription") as? String, "Margin records from the microphone when you choose Record Audio, and transcribes the recording on this Mac.")
        let task = try XCTUnwrap(SecTaskCreateFromSelf(nil))
        XCTAssertEqual(SecTaskCopyValueForEntitlement(task, "com.apple.security.device.audio-input" as CFString, nil) as? Bool, true)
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
