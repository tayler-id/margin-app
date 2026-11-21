import XCTest
@testable import Margin

/// M41.8: a recording's text from `SpeechTranscriber` on this Mac, in paragraphs at pauses of two
/// seconds, each starting with its time.
final class AudioTranscriptTests: XCTestCase {
    private typealias S = AudioTranscript.Segment

    /// A recording `say` makes of the words, which `[[slnc 3000]]` gives a three-second pause.
    static func say(_ words: String, to file: URL) throws {
        let say = Process()
        say.executableURL = URL(fileURLWithPath: "/usr/bin/say")
        say.arguments = ["-o", file.path, "--file-format=m4af", "--data-format=aac", words]
        try say.run()
        say.waitUntilExit()
        XCTAssertEqual(say.terminationStatus, 0, "say could not record")
    }

    func testParagraphsBreakAtPausesOfTwoSecondsEachWithItsTime() {
        XCTAssertEqual(AudioTranscript.markdown([S(start: 0, end: 2.94, text: "The pier runs 40 meters from the wall."), S(start: 2.94, end: 5.28, text: " Check the lamps at dusk."), S(start: 8.28, end: 10.38, text: " Low water is at 6.")]), "[00:00] The pier runs 40 meters from the wall. Check the lamps at dusk.\n\n[00:08] Low water is at 6.")
        // A pause of exactly two seconds breaks, and one just under it does not.
        XCTAssertEqual(AudioTranscript.markdown([S(start: 0, end: 1, text: "One."), S(start: 3, end: 4, text: "Two."), S(start: 5.99, end: 7, text: "Three.")]), "[00:00] One.\n\n[00:03] Two. Three.")
        XCTAssertEqual(AudioTranscript.markdown([S(start: 0, end: 1, text: "  ")]), "")
        XCTAssertEqual(AudioTranscript.markdown([]), "")
    }

    func testTimesPastAMinuteAndAnHour() {
        XCTAssertEqual(AudioTranscript.stamp(0), "[00:00]")
        XCTAssertEqual(AudioTranscript.stamp(75.6), "[01:15]")
        XCTAssertEqual(AudioTranscript.stamp(3723.2), "[1:02:03]")
    }

    func testTheFileKindsAreAudioByExtension() {
        XCTAssertEqual(["a.m4a", "b.MP3", "c.wav", "d.aiff", "e.aif", "f.caf", "g.png", "h.txt"].map { AudioTranscript.isAudio(URL(fileURLWithPath: $0)) }, [true, true, true, true, true, true, false, false])
    }

    /// The installed English model reads a recording into the same paragraphs, as it writes numbers.
    func testARecordingIsTranscribedOnThisMac() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("AudioTranscript-\(UUID().uuidString).m4a")
        defer { try? FileManager.default.removeItem(at: file) }
        try Self.say("The pier runs forty metres from the wall. Check the lamps at dusk. [[slnc 3000]] Low water is at six.", to: file)
        let segments = try await AudioTranscript.segments(file, locale: Locale(identifier: "en_US"))
        XCTAssertEqual(AudioTranscript.markdown(segments), "[00:00] The pier runs 40 meters from the wall. Check the lamps at dusk.\n\n[00:08] Low water is at 6.")
    }
}
