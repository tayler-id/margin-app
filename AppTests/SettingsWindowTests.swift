import AppKit
import SwiftUI
import XCTest
@testable import Margin

@MainActor
final class SettingsWindowTests: XCTestCase {
    func testTheFolderPathWritesTheHomeFolderAsATilde() {
        let model = SettingsModel()
        model.folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Documents/Margin", isDirectory: true)
        XCTAssertEqual(model.folderPath, "~/Documents/Margin")
        model.folder = URL(fileURLWithPath: "/Volumes/Stick/Notes", isDirectory: true)
        XCTAssertEqual(model.folderPath, "/Volumes/Stick/Notes")
    }

    /// Settings shows the stored editor settings, and each change reaches native once.
    func testEachEditorChangeReachesNativeOnce() {
        let model = SettingsModel()
        var told: [AppSettings.EditorSetting] = []
        model.onEditorChange = { told.append($0) }
        let stored = EditorSettings(profile: .github, fontFamily: .serif, fontSize: 16, maxLineWidth: nil, lineNumbers: true, spellCheck: false, remoteImages: false)
        model.show(editor: stored)
        XCTAssertEqual(model.editor, stored)
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.change(.maxLineWidth(64))
        model.change(.spellCheck(true))
        XCTAssertEqual(model.editor.maxLineWidth, 64)
        XCTAssertEqual(model.editor.spellCheck, true)
        XCTAssertEqual(told, [.maxLineWidth(64), .spellCheck(true)])
    }

    /// A file change reaches native once, and a name that cannot be a folder says why instead.
    func testFileChangesReachNativeAndABadFolderNameSaysWhy() {
        let model = SettingsModel()
        var told: [AppSettings.FileSetting] = []
        model.onFileChange = { told.append($0) }
        model.show(attachmentsFolder: "attachments", extraExtensions: ["txt"])
        XCTAssertEqual(model.extraExtensions, ["txt"])
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.change(.extraExtension("mdx", true))
        XCTAssertEqual(model.extraExtensions, ["txt", "mdx"])
        model.submit(attachmentsFolder: " images ")
        XCTAssertEqual(model.attachmentsFolder, "images")
        XCTAssertNil(model.attachmentsProblem)
        model.submit(attachmentsFolder: "images")
        model.submit(attachmentsFolder: "a/b")
        XCTAssertEqual(model.attachmentsFolder, "images", "a bad name changes nothing")
        XCTAssertEqual(model.attachmentsProblem, "A folder name can't be empty, start with a dot, or hold / or :.")
        XCTAssertEqual(told, [.extraExtension("mdx", true), .attachmentsFolder("images")])
    }

    /// The page's HTML carries the CSP that allows remote images or not, and reloading the page
    /// switches it.
    func testReloadingThePageSwitchesItsRemoteImagePolicy() throws {
        let host = EditorHost(webRoot: FileManager.default.temporaryDirectory)
        let page = URL(fileURLWithPath: "/app/index.html")
        XCTAssertTrue(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains(" https:"))
        host.reload(remoteImages: false)
        XCTAssertFalse(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains("https:"))
        host.reload(remoteImages: true)
        XCTAssertTrue(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains(" https:"))
    }

    /// The window is built once and stays hidden until ⌘, shows it.
    func testTheWindowIsCalledSettingsAndHoldsTheSwiftUIView() {
        let settings = SettingsWindow(model: SettingsModel())
        XCTAssertEqual(settings.window.title, "Settings")
        XCTAssertEqual(settings.window.identifier?.rawValue, "Settings")
        XCTAssertTrue(settings.window.contentViewController is NSHostingController<SettingsView>)
        XCTAssertFalse(settings.window.isVisible)
        XCTAssertFalse(settings.window.isReleasedWhenClosed, "closing keeps the window for the next ⌘,")
    }
}
