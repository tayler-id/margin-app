import AppKit
import XCTest
@testable import Margin

/// M40.3: the owner asked for the version and an update button "in like a purple" in Margin's
/// window, as Automic Vault has.
@MainActor
final class TitleBarTests: XCTestCase {
    private func window() -> NSWindow {
        NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .closable], backing: .buffered, defer: true)
    }

    func testTheTitleBarShowsTheVersionAtItsTrailingEnd() {
        let window = window()
        let bar = TitleBar(window: window, version: "0.1.7")
        XCTAssertEqual(bar.versionLabel.stringValue, "Version 0.1.7")
        XCTAssertEqual(window.titlebarAccessoryViewControllers.map(\.layoutAttribute), [.trailing])
        XCTAssertTrue(window.titlebarAccessoryViewControllers.first === bar.accessory)
    }

    func testTheUpdateButtonShowsInPurpleOnlyWhileAnUpdateWaits() {
        let window = window()
        let bar = TitleBar(window: window, version: "0.1.7")
        NotificationCenter.default.post(name: NSWindow.didBecomeKeyNotification, object: window)
        XCTAssertTrue(bar.updateButton.isHidden)
        bar.show(UpdateOffer(version: "0.1.8"))
        XCTAssertFalse(bar.updateButton.isHidden)
        XCTAssertEqual(bar.updateButton.title, "Update to 0.1.8")
        XCTAssertEqual(bar.updateButton.bezelColor, NSColor(srgbRed: 0x90 / 255.0, green: 0x53 / 255.0, blue: 0xED / 255.0, alpha: 1))
        XCTAssertEqual(bar.updateButton.attributedTitle.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, .white)
        bar.show(nil)
        XCTAssertTrue(bar.updateButton.isHidden)
    }

    /// M40.F4: AppKit drops a push button's bezel color while its window is not key, and white text
    /// on the gray it draws instead cannot be read. The title takes the label color there and turns
    /// white on the purple again when the window is key.
    func testTheUpdateButtonsTextStaysReadableWhileTheWindowIsNotKey() {
        let window = window()
        let bar = TitleBar(window: window, version: "0.1.7")
        bar.show(UpdateOffer(version: "0.1.8"))
        func text() -> NSColor? { bar.updateButton.attributedTitle.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor }
        XCTAssertEqual(text(), .labelColor, "a window that was never key")
        NotificationCenter.default.post(name: NSWindow.didBecomeKeyNotification, object: window)
        XCTAssertEqual(text(), .white, "the window became key")
        NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: window)
        XCTAssertEqual(text(), .labelColor, "another window became key")
        NotificationCenter.default.post(name: NSWindow.didBecomeKeyNotification, object: self.window())
        XCTAssertEqual(text(), .labelColor, "a different window became key")
        XCTAssertEqual(bar.updateButton.title, "Update to 0.1.8")
    }

    func testTheUpdateButtonOpensSparklesWindow() {
        let bar = TitleBar(window: window(), version: "0.1.7")
        var clicks = 0
        bar.onUpdate = { clicks += 1 }
        bar.show(UpdateOffer(version: "0.1.8"))
        bar.updateButton.performClick(nil)
        XCTAssertEqual(clicks, 1)
    }

    /// White text on Automic Vault's light purple passes WCAG AA, and on its dark purple it would not.
    func testWhiteTextOnThePurpleMeetsWCAGAA() throws {
        func contrast(_ color: NSColor) throws -> Double {
            let srgb = try XCTUnwrap(color.usingColorSpace(.sRGB))
            func linear(_ c: CGFloat) -> Double { c <= 0.04045 ? Double(c) / 12.92 : pow((Double(c) + 0.055) / 1.055, 2.4) }
            let luminance = 0.2126 * linear(srgb.redComponent) + 0.7152 * linear(srgb.greenComponent) + 0.0722 * linear(srgb.blueComponent)
            return (1.05 / (luminance + 0.05) * 100).rounded() / 100
        }
        XCTAssertEqual(try contrast(TitleBar.purple), 4.52)
        XCTAssertEqual(try contrast(NSColor(srgbRed: 0x9C / 255.0, green: 0x62 / 255.0, blue: 0xF9 / 255.0, alpha: 1)), 3.8)
    }

    /// M40.F3: a click on the running app's Update button reaches Sparkle's check, which opens
    /// Sparkle's window. Here the check is replaced, so no window shows.
    func testTheRunningAppSendsTheUpdateButtonsClickToSparkle() throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        let sparkle = delegate.updates.openSparkle
        var checks = 0
        delegate.updates.openSparkle = { _ in checks += 1 }
        defer {
            delegate.updates.openSparkle = sparkle
            delegate.updates.skipped()
        }
        delegate.updates.found(version: "0.1.9")
        delegate.panel.titleBar.updateButton.performClick(nil)
        XCTAssertEqual(checks, 1)
    }

    /// The running app hands an update Sparkle found to the title bar and the status item's menu,
    /// and takes it away from both when the user skips it.
    func testAnUpdateFoundReachesTheTitleBarAndTheMenu() throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        let menu = try XCTUnwrap(delegate.statusMenu)
        delegate.updates.found(version: "0.1.9")
        XCTAssertFalse(delegate.panel.titleBar.updateButton.isHidden)
        XCTAssertEqual(delegate.panel.titleBar.updateButton.title, "Update to 0.1.9")
        XCTAssertEqual(menu.items.first?.title, "Update to 0.1.9…")
        delegate.updates.skipped()
        XCTAssertTrue(delegate.panel.titleBar.updateButton.isHidden)
        XCTAssertNotEqual(menu.items.first?.title, "Update to 0.1.9…")
    }

    /// The window carries one title bar, with the version of the build running. The build under
    /// test is never a release's archive, so it says so (M40.F9).
    func testMarginsWindowCarriesTheTitleBar() {
        let panel = PanelController(editor: NSView())
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        XCTAssertEqual(panel.titleBar.versionLabel.stringValue, "Version \(version) (not released)")
        XCTAssertTrue(panel.panel.titlebarAccessoryViewControllers.contains { $0 === panel.titleBar.accessory })
    }
}
