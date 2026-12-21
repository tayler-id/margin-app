import AVFoundation
import Foundation
import Speech

/// Transcribe Audio… (M41.8, D34): `SpeechTranscriber` reads a recording on this Mac, and its text
/// lands in paragraphs at each pause of two seconds or more, each starting with its time.
enum AudioTranscript {
    struct Segment: Equatable, Sendable {
        var start: Double
        var end: Double
        var text: String
    }

    /// The silence that starts a new paragraph, in seconds.
    static let pause = 2.0
    static let kinds: Set<String> = ["m4a", "mp3", "wav", "aiff", "aif", "caf"]

    static func isAudio(_ file: URL) -> Bool { kinds.contains(file.pathExtension.lowercased()) }

    /// A time as `[mm:ss]`, or `[h:mm:ss]` from an hour on, rounded down to the second.
    static func stamp(_ seconds: Double) -> String {
        let whole = max(0, Int(seconds))
        let (hours, minutes, rest) = (whole / 3600, whole / 60 % 60, whole % 60)
        return hours > 0 ? String(format: "[%d:%02d:%02d]", hours, minutes, rest) : String(format: "[%02d:%02d]", minutes, rest)
    }

    static func markdown(_ segments: [Segment]) -> String {
        var paragraphs: [(start: Double, words: [String])] = []
        var end: Double?
        for segment in segments {
            let words = segment.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !words.isEmpty else { continue }
            if let end, segment.start - end < pause, !paragraphs.isEmpty {
                paragraphs[paragraphs.count - 1].words.append(words)
            } else {
                paragraphs.append((segment.start, [words]))
            }
            end = segment.end
        }
        return paragraphs.map { "\(stamp($0.start)) \($0.words.joined(separator: " "))" }.joined(separator: "\n\n")
    }

    /// The segments the installed model for `locale` reads from `file`, each with its time range.
    static func segments(_ file: URL, locale: Locale) async throws -> [Segment] {
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let audio = try AVAudioFile(forReading: file)
        async let read: [Segment] = transcriber.results.reduce(into: []) { found, result in
            found.append(Segment(start: result.range.start.seconds, end: result.range.end.seconds, text: String(result.text.characters)))
        }
        try await analyzer.start(inputAudioFile: audio, finishAfterFile: true)
        return try await read
    }
}

/// The speech model a language needs. macOS keeps them and downloads one through AssetInventory
/// when it is asked for, which D34 counts as macOS's own download, not Margin's (M41.8).
struct SpeechModels: Sendable {
    var supported: @Sendable (Locale) async -> Bool
    var installed: @Sendable (Locale) async -> Bool
    /// Downloads and installs the model, calling `progress` with the fraction done as it goes.
    var install: @Sendable (Locale, @escaping @Sendable (Double) -> Void) async throws -> Void

    private static func same(_ a: Locale, _ b: Locale) -> Bool { a.identifier(.bcp47) == b.identifier(.bcp47) }

    static let system = SpeechModels(
        supported: { locale in await SpeechTranscriber.supportedLocales.contains { same($0, locale) } },
        // AssetInventory.status answers supported for a model that is here and works on macOS 26, so the installed list decides.
        installed: { locale in await SpeechTranscriber.installedLocales.contains { same($0, locale) } },
        install: { locale, progress in
            let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
            guard let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) else { return }
            let watch = Task {
                while !Task.isCancelled {
                    progress(request.progress.fractionCompleted)
                    try? await Task.sleep(for: .milliseconds(500))
                }
            }
            defer { watch.cancel() }
            try await request.downloadAndInstall()
            progress(1)
        }
    )
}
