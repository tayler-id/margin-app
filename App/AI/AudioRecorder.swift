import AVFoundation
import Foundation
import Speech

/// What records Record Audio's recording (M41.10): the microphone in the app, a stand-in in tests.
protocol AudioRecording: AnyObject {
    func start(to file: URL) throws
    func stop() throws
}

/// Records the microphone into an M4A, AAC at 44.1 kHz in one channel, as speech needs.
final class MicrophoneRecorder: AudioRecording {
    private var recorder: AVAudioRecorder?

    struct CouldNotStart: LocalizedError {
        var errorDescription: String? { "Margin could not start recording." }
    }

    func start(to file: URL) throws {
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 1, AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue]
        let recorder = try AVAudioRecorder(url: file, settings: settings)
        guard recorder.record() else { throw CouldNotStart() }
        self.recorder = recorder
    }

    func stop() throws {
        recorder?.stop()
        recorder = nil
    }

    /// Whether Margin may hear the microphone. The first time, macOS asks the user, with the app's
    /// NSMicrophoneUsageDescription, and a no stands until System Settings changes it.
    static func allowed() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: true
        case .notDetermined: await AVCaptureDevice.requestAccess(for: .audio)
        default: false
        }
    }

    /// The language a recording is transcribed in: the Mac's own, or English when this Mac cannot transcribe that.
    static func language() async -> Locale {
        await SpeechTranscriber.supportedLocale(equivalentTo: .current) ?? Locale(identifier: "en_US")
    }
}
