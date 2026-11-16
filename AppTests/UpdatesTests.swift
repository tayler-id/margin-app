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
