import Foundation
import Observation

/// The page's AI commands on the phone (M37.8), run by the on-device model through the Mac's own
/// `AIRunner`. `AIController` gets no keys, so the phone can choose only the on-device model or Off,
/// and nothing leaves the phone. Off at first, as on the Mac.
@MainActor
@Observable
final class PhoneAI {
    private let settings: AppSettings
    /// Whether AI on this device is on, which the note screen's bar follows.
    private(set) var isOn: Bool
    private let editor: PhoneEditor
    private let controller: AIController
    private let runner: AIRunner
    private let availability: () async -> AIUnavailable?

    init(editor: PhoneEditor, model: PhoneModel, settings: AppSettings, makeOnDevice: (() -> any AIProvider)? = nil, availability: (() async -> AIUnavailable?)? = nil) {
        self.settings = settings
        self.editor = editor
        self.availability = availability ?? { await OnDeviceProvider(backend: .system, hasClaudeKey: { false }).availability() }
        isOn = settings.aiChoice == .onDevice
        let controller = AIController(settings: settings, keys: MemoryKeyStore(), makeOnDevice: makeOnDevice)
        self.controller = controller
        let host = editor.host
        runner = AIRunner(
            provider: { controller.provider() },
            send: { _ = try? await host.send($0) },
            describe: { (settings.aiChoice.rawValue, nil) },
            prepare: { [weak model] in await model?.aiPreparation(for: $0) ?? .refused("Open a note first.") }
        )
        let runner = runner
        host.onAIPrepare = { [weak model] in await model?.aiPreparation(for: nil).reply ?? AIPreparation.refused("Open a note first.").reply }
        host.onAIRun = { run in Task { await runner.run(run) } }
        host.onAICancel = { cancel in Task { await runner.cancel(cancel) } }
        host.onPageGone = { Task { await runner.pageGone() } }
        editor.aiState = { [settings] in .state(choice: settings.aiChoice, model: settings.claudeModel) }
    }

    /// Turns AI on this device on or off, and tells the page. Says whether AI is on after.
    @discardableResult
    func set(_ on: Bool) async -> Bool {
        // It stays off while the on-device model cannot run, so the bar shows no AI button that fails (M37.F2).
        let can = on ? await availability() == nil : false
        settings.aiChoice = can ? .onDevice : .off
        isOn = can
        _ = try? await editor.host.send(.setAI(.state(choice: settings.aiChoice, model: settings.claudeModel)))
        return isOn
    }

    /// Why the on-device model cannot run here, in the phone's words, or nil when it can.
    func unavailable() async -> String? {
        await availability().map(Self.sentence)
    }

    static func sentence(_ reason: AIUnavailable) -> String {
        switch reason {
        case .deviceNotEligible: "This iPhone cannot run Apple's on-device model."
        case .appleIntelligenceOff: "Turn on Apple Intelligence in Settings to use AI on this iPhone."
        case .modelNotReady: "The on-device model is still downloading. Try again soon."
        case .noKey, .offline, .noModel: reason.sentence
        }
    }
}
