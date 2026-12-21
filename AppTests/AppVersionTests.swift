import AppKit
import XCTest
@testable import Margin

/// M40.F9: main builds as the next version from the day a release goes to Apple, so on 2026-11-23
/// the owner's own build read 0.1.10 while 0.1.9 was the newest release. On 2026-12-01 they asked
/// for a build that is not a release to say so.
@MainActor
final class AppVersionTests: XCTestCase {
    func testOnlyABuildMadeAsAReleaseGoesByItsVersionAlone() {
        XCTAssertEqual(AppVersion.name(info: ["CFBundleShortVersionString": "0.1.10", "MarginReleased": "YES"]), "0.1.10")
        XCTAssertEqual(AppVersion.name(info: ["CFBundleShortVersionString": "0.1.10", "MarginReleased": "NO"]), "0.1.10 (not released)")
        XCTAssertEqual(AppVersion.name(info: ["CFBundleShortVersionString": "0.1.10"]), "0.1.10 (not released)", "a build that does not say")
        XCTAssertEqual(AppVersion.name(info: ["MarginReleased": "NO"]), "", "a build with no version")
    }

    /// The build under test is never a release's archive, so it carries project.yml's NO.
    func testABuildSaysInItsInfoWhetherItIsARelease() {
        XCTAssertEqual(Bundle.main.infoDictionary?["MarginReleased"] as? String, "NO")
    }

    func testTheTitleBarHasRoomForTheWholeLabel() {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .closable], backing: .buffered, defer: true)
        let bar = TitleBar(window: window, version: "0.1.10 (not released)")
        XCTAssertEqual(bar.versionLabel.stringValue, "Version 0.1.10 (not released)")
        // The row's insets are 8 and 10 points, and a label narrower than its text draws an ellipsis.
        XCTAssertGreaterThanOrEqual(bar.accessory.view.frame.width, bar.versionLabel.intrinsicContentSize.width + 18)
    }
}
