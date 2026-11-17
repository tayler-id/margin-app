import AppKit
import XCTest
@testable import Margin

/// M40.5: opening Margin from Applications or Finder shows its window, as Automic Vault does, and
/// a launch at login leaves it in the menu bar.
final class LaunchEventTests: XCTestCase {
    private func launch(atLogin: Bool) -> NSAppleEventDescriptor {
        let event = NSAppleEventDescriptor(eventClass: AEEventClass(kCoreEventClass), eventID: AEEventID(kAEOpenApplication), targetDescriptor: nil, returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
        if atLogin { event.setParam(NSAppleEventDescriptor(enumCode: OSType(keyAELaunchedAsLogInItem)), forKeyword: AEKeyword(keyAEPropData)) }
        return event
    }

    func testALaunchAtLoginOpensNoWindow() {
        XCTAssertTrue(LaunchEvent.launchedAtLogin(launch(atLogin: true)))
        XCTAssertFalse(LaunchEvent.opensWindow(isolated: false, event: launch(atLogin: true)))
    }

    func testALaunchFromApplicationsOrFinderOpensTheWindow() {
        XCTAssertFalse(LaunchEvent.launchedAtLogin(launch(atLogin: false)))
        XCTAssertEqual([LaunchEvent.opensWindow(isolated: false, event: launch(atLogin: false)), LaunchEvent.opensWindow(isolated: false, event: nil)], [true, true])
    }

    /// Tests and make shot run Margin isolated, and each opens the window itself when it means to.
    func testAnIsolatedRunOpensNoWindowAtLaunch() {
        XCTAssertFalse(LaunchEvent.opensWindow(isolated: true, event: launch(atLogin: false)))
    }

    /// Each kind of launch, with the words the `login` log records for it.
    func testEachLaunchSaysWhatItWas() {
        XCTAssertEqual(LaunchEvent.launch(isolated: false, event: launch(atLogin: false)).rawValue, "opened, so the window opens")
        XCTAssertEqual(LaunchEvent.launch(isolated: false, event: launch(atLogin: true)).rawValue, "at login, so no window opens")
        XCTAssertEqual(LaunchEvent.launch(isolated: true, event: launch(atLogin: false)).rawValue, "isolated, so no window opens")
    }

    /// M40.F3: the running app asked LaunchEvent about its own launch. The test host runs isolated.
    @MainActor
    func testTheRunningAppReadsItsLaunch() throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        XCTAssertEqual(delegate.launch, .isolated)
    }
}
