import SwiftUI

/// The AI tab of Settings: one choice, and what Claude or a hosted provider needs (SPEC "AI").
struct AIPane: View {
    let model: SettingsModel
    @State private var draft = ""
    @State private var serverName = ""
    @State private var serverCommand = ""

    var body: some View {
        Form {
            Section {
                Picker("AI", selection: Binding(get: { model.ai }, set: { model.setAI($0) })) {
                    Text("Off").tag(AIChoice.off)
                    Text("On this Mac").tag(AIChoice.onDevice)
                    Text("Claude").tag(AIChoice.claude)
                    Text("OpenAI").tag(AIChoice.openAI)
                    Text("Gemini").tag(AIChoice.gemini)
                    Text("OpenRouter").tag(AIChoice.openRouter)
                    Text("Local").tag(AIChoice.local)
                }
                .accessibilityIdentifier("AIChoice")
                if let sentence = model.aiSentence {
                    Text(sentence)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("AISentence")
                }
            }
            Section {
                Toggle("Find notes by meaning", isOn: Binding(get: { model.semanticSearch }, set: { model.setSemanticSearch($0) }))
                    .accessibilityIdentifier("SemanticSearch")
                Text("Type ? in the search field. It runs on this Mac, and notes kept out of AI stay out.")
                    .foregroundStyle(.secondary)
            }
            if model.ai == .onDevice {
                Section {
                    Toggle("Complete as I type", isOn: Binding(get: { model.complete }, set: { model.setComplete($0) }))
                        .accessibilityIdentifier("CompleteAsIType")
                    Text("When you pause at the end of a paragraph, the rest of the sentence shows in grey. Tab takes it. It runs on this Mac.")
                        .foregroundStyle(.secondary)
                }
            }
            if model.ai != .off {
                Section {
                    LabeledContent("What each run sent") {
                        Button("Show AI Log") { model.showAILog() }
                            .accessibilityIdentifier("ShowAILog")
                    }
                }
            }
            if model.ai == .claude {
                Section("Tools") {
                    ForEach(model.mcpServers, id: \.name) { server in
                        LabeledContent {
                            Button("Remove") { model.removeServer(named: server.name) }
                        } label: {
                            Text(server.name)
                            Text(server.command).foregroundStyle(.secondary)
                        }
                    }
                    TextField("Name", text: $serverName)
                        .accessibilityIdentifier("MCPServerName")
                    TextField("Command", text: $serverCommand, prompt: Text("npx -y @scope/server"))
                        .accessibilityIdentifier("MCPServerCommand")
                    Button("Add Server") {
                        model.addServer(name: serverName, command: serverCommand)
                        serverName = ""
                        serverCommand = ""
                    }
                    .disabled(serverName.trimmingCharacters(in: .whitespaces).isEmpty || serverCommand.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("AddMCPServer")
                    Text("A chat starts these MCP servers on this Mac while it is open. A tool that only reads runs, and any other asks first. What a tool gives back goes to Claude, up to 20,000 characters.")
                        .foregroundStyle(.secondary)
                }
            }
            if model.ai == .local {
                Section("Local") {
                    Picker("Server", selection: Binding(get: { model.localServer }, set: { model.setLocalServer($0) })) {
                        ForEach(LocalServer.allCases, id: \.self) { Text($0.name).tag($0) }
                    }
                    .accessibilityIdentifier("LocalServer")
                    TextField("Port", value: Binding(get: { model.localPort }, set: { model.setLocalPort($0) }), format: .number.grouping(.never))
                        .accessibilityIdentifier("LocalPort")
                    if model.hostedModels.isEmpty {
                        Text("No models yet. Start \(model.localServer.name) and download a model in it.")
                            .foregroundStyle(.secondary)
                    } else {
                        Picker("Model", selection: Binding(get: { model.hostedModel }, set: { model.setHostedModel($0) })) {
                            ForEach(model.hostedModels, id: \.self) { Text($0).tag($0) }
                        }
                        .accessibilityIdentifier("LocalModel")
                    }
                }
            }
            if model.ai == .claude || model.ai.hosted != nil {
                Section(model.ai.hosted?.name ?? "Claude") {
                    if model.hasAIKey {
                        LabeledContent("API key") {
                            HStack {
                                Text("In your Keychain").foregroundStyle(.secondary)
                                Button("Remove") { model.removeKey() }
                                    .accessibilityIdentifier("RemoveAIKey")
                            }
                        }
                    } else {
                        HStack {
                            SecureField("API key", text: $draft)
                                .accessibilityIdentifier("AIKey")
                            Button("Save") {
                                model.saveKey(draft)
                                draft = ""
                            }
                            .disabled(draft.isEmpty)
                            .accessibilityIdentifier("SaveAIKey")
                        }
                    }
                    if model.ai == .claude {
                        Picker("Model", selection: Binding(get: { model.claudeModel }, set: { model.setClaudeModel($0) })) {
                            Text("Opus 5.5").tag(ClaudeModel.opus)
                            Text("Sonnet 5.5").tag(ClaudeModel.sonnet)
                            Text("Haiku 5.5").tag(ClaudeModel.haiku)
                        }
                        .accessibilityIdentifier("ClaudeModel")
                    } else {
                        Picker("Model", selection: Binding(get: { model.hostedModel }, set: { model.setHostedModel($0) })) {
                            ForEach(model.hostedModels, id: \.self) { Text($0).tag($0) }
                        }
                        .accessibilityIdentifier("HostedModel")
                    }
                }
            }
        }
        .formStyle(.grouped)
    }
}
