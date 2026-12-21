import SwiftUI

/// The setup for one kind of agent.
enum AgentSetup: String, CaseIterable, Identifiable {
    case claudeCode = "Claude Code"
    case codex = "Codex"
    case anyClient = "Any MCP client"

    var id: String { rawValue }

    private static func quoted(_ path: String) -> String {
        guard path.contains(where: { !($0.isASCII && ($0.isLetter || $0.isNumber || "/._-".contains($0))) }) else { return path }
        return "'" + path.replacingOccurrences(of: "'", with: #"'\''"#) + "'"
    }

    func text(helper: String) -> String {
        switch self {
        case .claudeCode: return "claude mcp add --scope user margin -- \(Self.quoted(helper)) mcp"
        case .codex: return "codex mcp add margin -- \(Self.quoted(helper)) mcp"
        case .anyClient:
            let config = ["mcpServers": ["margin": ["command": helper, "args": ["mcp"]]]]
            let data = (try? JSONSerialization.data(withJSONObject: config, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data()
            return String(decoding: data, as: UTF8.self)
        }
    }
}

extension AgentEvent {
    /// What the agent did, in the words the Agents pane shows.
    var line: String {
        let action: String
        switch tool {
        case "search_notes": action = "searched notes"
        case "list_notes": action = "listed notes"
        case "read_note": action = "read \(note ?? "a note")"
        case "outline": action = "outlined \(note ?? "a note")"
        case "propose_edit": action = "proposed an edit to \(note ?? "a note")"
        case "propose_note": action = "proposed a note"
        default: action = tool
        }
        switch outcome {
        case .ok: return action
        case .refused: return "\(action), refused"
        case .stale: return "\(action), stale"
        }
    }
}

/// The Agents tab of Settings (SPEC "Agents").
struct AgentsPane: View {
    let model: SettingsModel
    @State private var copied: AgentSetup?

    var body: some View {
        Form {
            Section {
                Toggle("Let coding agents connect", isOn: Binding(get: { model.agentsOn }, set: { model.setAgents($0) }))
                    .accessibilityIdentifier("AgentsOn")
                Text("Agents can search and read notes on this Mac. Each edit waits for your Accept, and notes kept out of AI stay out.")
                    .foregroundStyle(.secondary)
                if let problem = model.agentProblem {
                    Text(problem).accessibilityIdentifier("AgentsProblem")
                }
            }
            Section("Setup") {
                ForEach(AgentSetup.allCases) { setup in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(setup.rawValue)
                            Spacer()
                            Button(copied == setup ? "Copied" : "Copy") {
                                model.copySetup(setup)
                                copied = setup
                            }
                            .accessibilityIdentifier("CopySetup-\(setup.rawValue)")
                        }
                        Text(setup.text(helper: model.helperPath))
                            .font(.system(.caption, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                    }
                }
            }
            Section {
                Text("This switch is not a lock. Notes are plain files, so an agent on this Mac can read them from disk without connecting. Connecting adds search, structure and reviewed edits.")
                    .foregroundStyle(.secondary)
                    .accessibilityIdentifier("AgentsNotALock")
            }
            Section("Recent") {
                if model.recentAgentEvents.isEmpty {
                    Text("No agent has connected since Margin started.")
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("AgentsNoEvents")
                }
                ForEach(Array(model.recentAgentEvents.enumerated()), id: \.offset) { _, event in
                    HStack(alignment: .firstTextBaseline) {
                        Text(event.client).fontWeight(.medium)
                        Text(event.line).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                        Spacer()
                        Text(event.at, format: .dateTime.hour().minute().second())
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("AgentEvent")
                }
            }
        }
        .formStyle(.grouped)
    }
}
