import XCTest

/// A small, seeded random generator, so a soak run repeats from its seed.
private struct SplitMix64 {
    var state: UInt64
    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
    mutating func below(_ n: Int) -> Int { Int(next() % UInt64(n)) }
}

/// M10.1: random actions through the real panel for MARGIN_SOAK_MINUTES (30 by default) from
/// MARGIN_SOAK_SEED, while a model holds what every note should contain. At the end the panel
/// closes, tools/soak.sh runs `leaks` on the app and judges it against an idle launch, and the
/// notes folder must match the model.
/// tools/e2e.sh leaves this class out of the full suite; `make soak` runs it.
final class SoakUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testSeededRandomActions() throws {
        // Plain dictionary words, so autocorrect leaves the typed text as the model expects.
        let words = ["oat", "milk", "bread", "plan", "note", "list", "tea", "rice", "apple", "walk", "lamp", "desk"]
        let environment = ProcessInfo.processInfo.environment
        let seed = UInt64(environment["MARGIN_SOAK_SEED"] ?? "") ?? 1
        let minutes = Double(environment["MARGIN_SOAK_MINUTES"] ?? "") ?? 30
        let markers = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("margin-soak-\(seed)")
        try FileManager.default.createDirectory(at: markers, withIntermediateDirectories: true)
        var random = SplitMix64(state: seed)
        // The notes end mid-sentence, so text typed at the end never starts a sentence for macOS to
        // capitalize.
        var model = ["Groceries": "oat milk", "Ideas": "plan", "Desk": "lamp"]
        let app = try launchMargin(notes: model.map { (path: "\($0.key).md", text: $0.value, modified: Date()) })
        let root = try XCTUnwrap(app.launchArguments.last)
        var open = false
        var current: String?
        var mode = 1
        var created = 0
        var actions = 0
        let deadline = Date().addingTimeInterval(minutes * 60)
        let editor = app.webViews.firstMatch.textViews.firstMatch

        func ensureOpen() {
            guard !open else { return }
            app.send("margin://toggle")
            XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened at action \(actions)")
            open = true
        }
        func typeAtEnd(of title: String) {
            if mode == 3 {
                app.typeKey("1", modifierFlags: .command)
                mode = 1
            }
            XCTAssertTrue(editor.waitForExistence(timeout: 5))
            editor.click()
            editor.typeKey(.downArrow, modifierFlags: .command)
            var text = (0..<(1 + random.below(4))).map { _ in words[random.below(words.count)] }.joined(separator: " ")
            // macOS capitalizes the first word typed into an empty note on some runs and not others
            // (9 of 134 new notes in seed 1793665816), so that word goes in capitalized.
            if (model[title] ?? "").isEmpty { text = text.prefix(1).uppercased() + text.dropFirst() }
            editor.typeText(" " + text)
            model[title] = (model[title] ?? "") + " " + text
        }

        while Date() < deadline {
            actions += 1
            XCTAssertNotEqual(app.state, .notRunning, "Margin quit or crashed before action \(actions), seed \(seed)")
            switch random.below(10) {
            case 0, 1:
                ensureOpen()
                let title = model.keys.sorted()[random.below(model.count)]
                app.send("margin://open?path=\(title.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? title).md")
                current = title
                typeAtEnd(of: title)
            case 2, 3, 4:
                ensureOpen()
                guard let title = current else { continue }
                typeAtEnd(of: title)
            case 5:
                ensureOpen()
                created += 1
                let title = "Soak \(seed) \(created)"
                app.typeKey("l", modifierFlags: .command)
                app.typeText(title)
                app.typeKey(.return, modifierFlags: .command)
                model[title] = ""
                current = title
                typeAtEnd(of: title)
            case 6:
                ensureOpen()
                mode = 1 + random.below(3)
                app.typeKey("\(mode)", modifierFlags: .command)
            case 7:
                ensureOpen()
                app.typeKey("l", modifierFlags: .command)
                app.typeText(words[random.below(words.count)])
                app.typeKey(.escape, modifierFlags: [])
            case 8:
                guard open, current != nil, mode != 3 else { continue }
                editor.typeKey("z", modifierFlags: .command)
                editor.typeKey("z", modifierFlags: [.command, .shift])
            default:
                guard open else { continue }
                app.typeKey("w", modifierFlags: .command)
                XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "⌘W closed the panel at action \(actions)")
                open = false
            }
        }

        if open {
            app.typeKey("w", modifierFlags: .command)
            XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5))
        }
        sleep(2)
        try "\(root)\n".write(to: markers.appendingPathComponent("ready"), atomically: true, encoding: .utf8)
        let leaksDone = markers.appendingPathComponent("leaks-status")
        let waited = NSPredicate { _, _ in FileManager.default.fileExists(atPath: leaksDone.path) }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: waited, object: nil)], timeout: 600), .completed, "tools/soak.sh ran leaks")
        let status = try String(contentsOf: leaksDone, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        XCTAssertEqual(status, "0", "leaks found a leak an idle launch does not have; see the soak log")
        XCTAssertNotEqual(app.state, .notRunning, "Margin was still running at the end")

        let files = try FileManager.default.contentsOfDirectory(atPath: root).filter { $0.hasSuffix(".md") }.sorted()
        XCTAssertEqual(files, model.keys.map { "\($0).md" }.sorted(), "the notes folder holds exactly the model's notes, seed \(seed)")
        for (title, text) in model {
            XCTAssertEqual(try String(contentsOf: URL(fileURLWithPath: root).appendingPathComponent("\(title).md"), encoding: .utf8), text, "\(title).md, seed \(seed)")
        }
        print("soak seed \(seed): \(actions) actions over \(minutes) minutes, \(model.count) notes")
    }
}
