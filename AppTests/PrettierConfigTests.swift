import XCTest
@testable import Margin

/// M24.521: the nearest Prettier config, found as Prettier 3.9.10's own search finds it.
final class PrettierConfigTests: XCTestCase {
    private var root: URL!
    private let asked = LockedList<URL>()

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PrettierConfigTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work/Trip"), withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private var trip: URL { root.appendingPathComponent("Work/Trip") }

    func testTheNearestFolderWithAConfigWins() throws {
        try write(".prettierrc.json", "{}")
        try write("Work/.prettierrc", "semi: false\n")
        XCTAssertEqual(PrettierConfigLookup.find(from: trip), FoundPrettierConfig(name: ".prettierrc", text: "semi: false\n", folder: "Trip"))
    }

    /// In one folder, the first of Prettier's names that is there.
    func testInOneFolderPrettiersOrderPicks() throws {
        try write("Work/Trip/.prettierrc.yaml", "semi: false\n")
        try write("Work/Trip/.prettierrc.json", "{\"semi\": true}")
        XCTAssertEqual(PrettierConfigLookup.find(from: trip), FoundPrettierConfig(name: ".prettierrc.json", text: "{\"semi\": true}", folder: ""))
    }

    func testAPackageFileCountsOnlyWithAPrettierKey() throws {
        try write("Work/package.json", "{\"name\": \"notes\"}")
        try write(".prettierrc", "{}")
        XCTAssertEqual(PrettierConfigLookup.find(from: trip), FoundPrettierConfig(name: ".prettierrc", text: "{}", folder: "Work/Trip"))
        try write("Work/package.json", "{\"name\": \"notes\", \"prettier\": {\"tabWidth\": 4}}")
        XCTAssertEqual(PrettierConfigLookup.find(from: trip), FoundPrettierConfig(name: "package.json", text: "{\"name\": \"notes\", \"prettier\": {\"tabWidth\": 4}}", folder: "Trip"))
    }

    /// A script config is named so the page can say Margin does not run it, and never read.
    func testAScriptConfigIsNamedAndNotRead() throws {
        try write("Work/prettier.config.js", "module.exports = { semi: false };\n")
        XCTAssertEqual(PrettierConfigLookup.find(from: trip), FoundPrettierConfig(name: "prettier.config.js", text: "", folder: "Trip"))
    }

    func testAConfigStillInICloudSaysSoAndDownloads() throws {
        try write("Work/.prettierrc", "semi: false\n")
        let held = root.appendingPathComponent("Work/.prettierrc").standardizedFileURL.path
        let asked = asked
        let icloud = ICloudFile(isDataless: { $0.standardizedFileURL.path == held }, startDownload: { asked.append($0) })
        XCTAssertEqual(PrettierConfigLookup.find(from: trip, icloud: icloud), FoundPrettierConfig(name: ".prettierrc", text: "", folder: "Trip", problem: ".prettierrc is still downloading from iCloud."))
        XCTAssertEqual(asked.items.map(\.lastPathComponent), [".prettierrc"])
    }

    func testNoConfigIsNone() {
        XCTAssertNil(PrettierConfigLookup.find(from: trip))
    }
}
