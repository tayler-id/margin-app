import XCTest

/// Agents, in the real app: the helper an agent runs reaches the running Margin over its socket.
final class AgentUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Runs the built app's own `margin` helper, as an agent's shell does, against this test's
    /// socket. It never starts another Margin.
    private func margin(_ arguments: [String], socket: String) throws -> (status: Int32, printed: String) {
        let helper = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("Margin.app/Contents/Helpers/margin")
        // A build with no helper is a failure, never a skip.
        guard FileManager.default.isExecutableFile(atPath: helper.path) else { throw CocoaError(.fileNoSuchFile, userInfo: [NSFilePathErrorKey: helper.path]) }
        let process = Process()
        process.executableURL = helper
        process.arguments = arguments
        process.environment = ["MARGIN_AGENT_SOCKET": socket, "MARGIN_AGENT_NO_LAUNCH": "1"]
        let printed = Pipe()
        process.standardOutput = printed
        process.standardError = printed
        try process.run()
        process.waitUntilExit()
        return (process.terminationStatus, String(decoding: printed.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self))
    }

    /// What `name` holds on disk, read fresh.
    private func text(_ app: XCUIApplication, _ name: String) throws -> String {
        String(decoding: try Data(contentsOf: URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)), as: UTF8.self)
    }

    @MainActor
    private func keep(_ element: XCUIElement, _ name: String) {
        let shot = XCTAttachment(screenshot: element.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// SPEC "Agents" (M29.5, M29.7): a proposal from the helper changes nothing until the user
    /// accepts it in the panel, and the Agents pane lists what the agent read and proposed.
    @MainActor
    func testAnAgentsProposalWaitsForAcceptInThePanel_andTheAgentsPaneListsWhatItDid() throws {
        // A Unix socket's path holds 103 bytes, and the runner's temp folder takes most of them.
        // README.md beside this file says why this path may be what made macOS ask its question.
        let socket = NSTemporaryDirectory() + "m\(UUID().uuidString.prefix(4)).sock"
        XCTAssertLessThan(socket.utf8.count, 104, "the socket path fits")
        let app = try launchMargin(notes: [(path: "Plan.md", text: "Ship in May.\n", modified: Date())], arguments: ["-MarginAgentSocket", socket])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")

        // A run that names its socket starts with Agents on. The switch in Settings is the user's
        // way to turn it off, and off means nothing listens.
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        settings.radioButtons["Agents"].click()
        let toggle = settings.descendants(matching: .any)["AgentsOn"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), "the Agents tab shows the switch")
        XCTAssertEqual(toggle.value as? Int, 1, "Agents is on")
        toggle.click()
        XCTAssertEqual(toggle.value as? Int, 0, "the switch turned off")
        let refused = try margin(["read", "Plan.md"], socket: socket)
        XCTAssertEqual(refused.status, 1, refused.printed)
        XCTAssertEqual(refused.printed, "margin: Margin is not listening. Turn on Agents in Margin's Settings.\n")
        toggle.click()
        XCTAssertEqual(toggle.value as? Int, 1, "the switch turned on again")
        XCTAssertFalse(settings.descendants(matching: .any)["AgentsProblem"].firstMatch.exists, "the socket opened")
        XCTAssertTrue(settings.descendants(matching: .any)["AgentsNoEvents"].firstMatch.exists, "nothing has reached Margin yet")

        let read = try margin(["read", "Plan.md"], socket: socket)
        XCTAssertEqual(read.status, 0, read.printed)
        XCTAssertTrue(read.printed.contains("Ship in May."), read.printed)
        let proposed = try margin(["propose", "Plan.md", "--find", "May", "--replace", "June", "--why", "The date moved."], socket: socket)
        XCTAssertEqual(proposed.status, 0, proposed.printed)
        XCTAssertTrue(proposed.printed.contains("Proposed. The user reviews it in Margin, and nothing changes until they accept it."), proposed.printed)
        XCTAssertEqual(try text(app, "Plan.md"), "Ship in May.\n", "the file is as it was until Accept")

        // The pane lists both calls, newest first.
        let events = settings.descendants(matching: .any).matching(identifier: "AgentEvent")
        let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 2"), object: events)
        XCTAssertEqual(XCTWaiter().wait(for: [listed], timeout: 5), .completed, "the pane lists the read and the proposal")
        // A combined row gives its words as its value here, and as its label on some systems.
        let lines = events.allElementsBoundByIndex.map { [$0.label, $0.value as? String ?? "", $0.title].joined(separator: " ") }
        XCTAssertTrue(lines[0].contains("proposed an edit to Plan.md"), "the newest line is the proposal: \(lines)")
        XCTAssertTrue(lines[1].contains("read Plan.md"), "the one under it is the read: \(lines)")
        keep(settings, "settings-agents-log")

        settings.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(settings.waitForNonExistence(timeout: 5), "Settings closed")
        if !app.panel.exists { app.send("margin://toggle") }
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel is open")

        let review = app.panel.buttons["Review 1 proposal"]
        XCTAssertTrue(review.waitForExistence(timeout: 5), "the panel offers the proposal for review")
        review.click()
        let accept = app.buttons["Accept All"]
        XCTAssertTrue(accept.waitForExistence(timeout: 5), "the review opened")
        // The review writes the agent's name, a colon and its reason. The helper's command line calls itself margin-cli.
        XCTAssertTrue(app.staticTexts["margin-cli: The date moved."].waitForExistence(timeout: 5), "with the agent's name and its reason")
        keep(app.panel, "agent-proposal-review")
        XCTAssertEqual(try text(app, "Plan.md"), "Ship in May.\n", "opening the review changes nothing")
        accept.click()
        let apply = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Apply' OR title BEGINSWITH 'Apply'")).firstMatch
        XCTAssertTrue(apply.waitForExistence(timeout: 5), "Apply is offered once a change is accepted")
        apply.click()
        XCTAssertTrue(app.staticTexts["Changed 1 note."].waitForExistence(timeout: 5), "the review says what it changed")
        keep(app.panel, "agent-proposal-applied")
        XCTAssertEqual(try text(app, "Plan.md"), "Ship in June.\n", "Accept and Apply wrote the note")
    }
}
