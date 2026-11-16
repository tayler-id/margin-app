import AppKit
import Sparkle
import XCTest
@testable import Margin

/// M39.8: the owner asked for a button whenever an update is ready. Sparkle finds the update once a
/// day, Margin shows "Update to x.y.z" instead of a window, and skipping the version takes it away.
@MainActor
final class UpdatesTests: XCTestCase {
    func testAFoundUpdateBecomesTheButtonOnceAndSkippingItTakesTheButtonAway() {
        let updates = Updates()
        var shown: [UpdateOffer?] = []
        updates.onChange = { shown.append($0) }
        updates.found(version: "0.1.7")
        updates.found(version: "0.1.7")
        XCTAssertEqual(updates.offer?.title, "Update to 0.1.7")
        updates.skipped()
        XCTAssertEqual(shown, [UpdateOffer(version: "0.1.7"), nil])
    }

    @available(*, deprecated, message: "SUAppcastItem(dictionary:) is the only public way to make an item")
    func testSparkleShowsAScheduledUpdateAsAGentleReminderAndNeverAsAWindow() throws {
        let updates = Updates()
        let enclosure: [String: Any] = ["url": "https://github.com/tayler-id/margin-releases/releases/download/v0.1.7/Margin-0.1.7.zip", "sparkle:version": "0.1.7", "sparkle:shortVersionString": "0.1.7", "length": "9403757", "type": "application/octet-stream"]
        let update = try XCTUnwrap(SUAppcastItem(dictionary: ["title": "Margin 0.1.7", "enclosure": enclosure]))
        XCTAssertEqual(update.displayVersionString, "0.1.7")
        XCTAssertTrue(updates.supportsGentleScheduledUpdateReminders)
        XCTAssertFalse(updates.standardUserDriverShouldHandleShowingScheduledUpdate(update, andInImmediateFocus: false))
        XCTAssertFalse(updates.standardUserDriverShouldHandleShowingScheduledUpdate(update, andInImmediateFocus: true))
    }

    /// M40.4: the owner's 0.1.6 fetched a feed holding 0.1.7 and showed no button they saw, and
    /// nothing said what the check found. Each result now says so in the log.
    @available(*, deprecated, message: "SUAppcastItem(dictionary:) is the only public way to make an item")
    func testEachCheckSaysInTheLogWhatItFound() throws {
        let updates = Updates()
        var lines: [String] = []
        updates.record = { lines.append($0) }
        let enclosure: [String: Any] = ["url": "https://github.com/tayler-id/margin-releases/releases/download/v0.1.8/Margin-0.1.8.zip", "sparkle:version": "0.1.8", "sparkle:shortVersionString": "0.1.8", "length": "10481680", "type": "application/octet-stream"]
        let item = try XCTUnwrap(SUAppcastItem(dictionary: ["title": "Margin 0.1.8", "enclosure": enclosure]))
        let updater = SPUUpdater(hostBundle: .main, applicationBundle: .main, userDriver: SPUStandardUserDriver(hostBundle: .main, delegate: nil), delegate: nil)
        let none = NSError(domain: SUSparkleErrorDomain, code: Int(SUError.noUpdateError.rawValue), userInfo: [NSLocalizedDescriptionKey: "You’re up to date!"])
        let offline = NSError(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet, userInfo: [NSLocalizedDescriptionKey: "The Internet connection appears to be offline."])
        updates.updater(updater, didFindValidUpdate: item)
        updates.found(version: "0.1.8")
        updates.updaterDidNotFindUpdate(updater, error: none)
        updates.updater(updater, didAbortWithError: none)
        updates.updater(updater, didAbortWithError: offline)
        XCTAssertEqual(lines, [
            "update check found 0.1.8",
            "update offered 0.1.8 in the title bar and the menu",
            "update check found no update: You’re up to date!",
            "update check failed: The Internet connection appears to be offline.",
        ])
    }

    /// The daily check is on until the user turns it off in Settings, and the switch tells native.
    func testTheSettingsSwitchStartsOnAndTellsNative() {
        let model = SettingsModel()
        var told: [Bool] = []
        model.onChecksDailyChange = { told.append($0) }
        XCTAssertTrue(model.checksDaily)
        model.setChecksDaily(false)
        XCTAssertEqual([model.checksDaily ? 1 : 0], [0])
        XCTAssertEqual(told, [false])
    }

    func testTheAppChecksTheFeedBesideTheDocsSiteOnceADayWithItsOwnKey() {
        let info = Bundle.main.infoDictionary ?? [:]
        XCTAssertEqual(info["SUFeedURL"] as? String, "https://tayler-id.github.io/margin-releases/appcast.xml")
        XCTAssertEqual(info["SUPublicEDKey"] as? String, "xF39MoSyMB+C2g6JAHn0hXNUx5DV4qr3vJr+E72TGFI=")
        XCTAssertEqual(info["SUEnableAutomaticChecks"] as? Bool, true)
        XCTAssertEqual(info["SUScheduledCheckInterval"] as? Int, 86400)
        XCTAssertEqual(info["CFBundleVersion"] as? String, info["CFBundleShortVersionString"] as? String, "Sparkle compares build numbers")
    }
}
