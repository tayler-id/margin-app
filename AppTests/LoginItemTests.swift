import XCTest
@testable import Margin

@MainActor
final class LoginItemTests: XCTestCase {
    private let installed = URL(fileURLWithPath: "/Applications/Margin.app", isDirectory: true)

    func testTheFirstLaunchFromApplicationsTurnsLaunchAtLoginOnOnce() throws {
        let settings = AppSettings(defaults: MemorySettings())
        let item = MemoryLoginItem()
        LoginItemDefault.applyOnce(to: item, settings: settings, bundle: installed)
        XCTAssertTrue(item.isEnabled)
        try item.setEnabled(false)
        LoginItemDefault.applyOnce(to: item, settings: settings, bundle: installed)
        XCTAssertFalse(item.isEnabled, "the user turned it off, and it stays off")
    }

    func testABuildOutsideApplicationsNeverTurnsItOn() {
        let settings = AppSettings(defaults: MemorySettings())
        let item = MemoryLoginItem()
        LoginItemDefault.applyOnce(to: item, settings: settings, bundle: URL(fileURLWithPath: "/Users/someone/Projects/margin/build/DerivedData/Build/Products/Debug/Margin.app"))
        XCTAssertFalse(item.isEnabled)
        XCTAssertFalse(settings.loginItemDefaulted, "a later install still gets its first launch")
    }

    func testTheSettingsSwitchReachesNativeOnce() {
        let model = SettingsModel()
        var told: [Bool] = []
        model.onLaunchAtLoginChange = { told.append($0) }
        model.show(launchAtLogin: true)
        XCTAssertTrue(model.launchAtLogin)
        model.setLaunchAtLogin(false)
        XCTAssertFalse(model.launchAtLogin)
        XCTAssertEqual(told, [false])
    }
}
