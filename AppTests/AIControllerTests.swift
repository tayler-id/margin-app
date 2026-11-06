import XCTest
@testable import Margin

@MainActor
final class AIControllerTests: XCTestCase {
    private let key = "sk-ant-planted-key-0123456789"
    private var storage: MemorySettings!
    private var settings: AppSettings!
    private var keys: MemoryKeyStore!
    private var made: [String] = []

    override func setUp() async throws {
        storage = MemorySettings()
        settings = AppSettings(defaults: storage)
        keys = MemoryKeyStore()
        made = []
    }

    private func controller(onDevice: AIUnavailable? = nil, claude: AIUnavailable? = nil) -> AIController {
        AIController(
            settings: settings,
            keys: keys,
            makeOnDevice: { [self] in
                made.append("on device")
                return FakeProvider(unavailable: onDevice, events: [])
            },
            makeClaude: { [self] _, model in
                made.append("claude \(model.rawValue)")
                return FakeProvider(unavailable: claude, events: [])
            }
        )
    }

    func testAIIsOffUntilTheUserTurnsItOn() {
        XCTAssertEqual(settings.aiChoice, .off)
        XCTAssertEqual(settings.claudeModel, .opus)
    }

    func testTheChoiceAndModelAreKept() {
        settings.aiChoice = .claude
        settings.claudeModel = .haiku
        let again = AppSettings(defaults: storage)
        XCTAssertEqual(again.aiChoice, .claude)
        XCTAssertEqual(again.claudeModel, .haiku)
    }

    /// With Off nothing is built, so no provider and no URLSession exists.
    func testOffBuildsNoProvider() async {
        let ai = controller()
        XCTAssertNil(ai.provider())
        let sentence = await ai.availabilitySentence()
        XCTAssertNil(sentence)
        XCTAssertEqual(made, [])
    }

    func testEachChoiceBuildsItsProvider() {
        settings.aiChoice = .onDevice
        XCTAssertNotNil(controller().provider())
        settings.aiChoice = .claude
        settings.claudeModel = .sonnet
        XCTAssertNotNil(controller().provider())
        XCTAssertEqual(made, ["on device", "claude claude-sonnet-5-5"])
    }

    func testTheSentenceComesFromTheProvidersAvailability() async {
        settings.aiChoice = .onDevice
        let down = await controller(onDevice: .appleIntelligenceOff).availabilitySentence()
        XCTAssertEqual(down, AIUnavailable.appleIntelligenceOff.sentence)
        let ready = await controller().availabilitySentence()
        XCTAssertEqual(ready, "Stays on this Mac.")
        settings.aiChoice = .claude
        let noKey = await controller(claude: .noKey).availabilitySentence()
        XCTAssertEqual(noKey, AIUnavailable.noKey.sentence)
        let working = await controller().availabilitySentence()
        XCTAssertNil(working)
    }

    func testAKeySavesAndRemoves() throws {
        let ai = controller()
        XCTAssertFalse(ai.hasKey)
        try ai.saveKey("  \(key)\n")
        XCTAssertEqual(keys.read(), key, "pasted space and newlines are not part of the key")
        XCTAssertTrue(ai.hasKey)
        try ai.removeKey()
        XCTAssertFalse(ai.hasKey)
    }

    /// A key copied from a wrapped line or a web page can carry a break or an invisible character,
    /// and Claude refuses the whole key for it. A key holds only printable ASCII.
    func testAKeyLosesAnythingThatCannotBePartOfOne() throws {
        for pasted in ["sk-ant-\nplanted-key-0123456789", "sk-ant- planted-key-0123456789", "sk-ant-\u{200B}planted-key-0123456789", "sk-ant-p\u{200D}lanted-key-0123456789", "\u{FEFF}sk-ant-planted-key-\u{A0}0123456789\r\n"] {
            let ai = controller()
            try ai.saveKey(pasted)
            XCTAssertEqual(keys.read(), key, pasted)
            try keys.delete()
        }
    }

    func testABlankKeyIsNotSaved() throws {
        try controller().saveKey("   \n")
        XCTAssertNil(keys.read())
    }

    /// The key goes to the key store alone. Settings and the window's model never hold it.
    func testAPlantedKeyReachesNoSetting() throws {
        let ai = controller()
        settings.aiChoice = .claude
        try ai.saveKey(key)
        let store: MemorySettings = storage
        let stored = String(describing: Mirror(reflecting: store).children.map(\.value))
        XCTAssertTrue(stored.contains("claude"), "the mirror reads the stored settings")
        XCTAssertFalse(stored.contains(key))
        let window = SettingsModel()
        window.show(ai: settings.aiChoice, model: settings.claudeModel, hasKey: ai.hasKey, sentence: nil)
        XCTAssertFalse(String(describing: Mirror(reflecting: window).children.map(\.value)).contains(key))
    }

    func testTheWindowTellsNativeWhatChanged() {
        let window = SettingsModel()
        var told: [String] = []
        window.onAIChange = { told.append("\($0)") }
        window.onClaudeModelChange = { told.append($0.rawValue) }
        window.onSaveKey = { told.append("save \($0)") }
        window.onRemoveKey = { told.append("remove") }
        window.setAI(.claude)
        window.setClaudeModel(.haiku)
        window.saveKey("k")
        window.removeKey()
        XCTAssertEqual(told, ["claude", "claude-haiku-5-5", "save k", "remove"])
        XCTAssertEqual(window.ai, .claude)
        XCTAssertEqual(window.claudeModel, .haiku)
    }
}
