import SwiftUI

/// The Databases tab of Settings (SPEC "Databases").
struct DatabasesPane: View {
    let model: SettingsModel
    @State private var draft: ConnectionDraft?

    var body: some View {
        Form {
            Section("Connections") {
                if model.connections.isEmpty {
                    Text("No connections yet.")
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("NoConnections")
                }
                ForEach(model.connections) { connection in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(connection.name)
                            Text(connection.summary)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Edit") { draft = ConnectionDraft(connection) }
                        Button("Remove") { Task { await model.removeConnection(connection.id) } }
                    }
                    .accessibilityIdentifier("Connection-\(connection.name)")
                }
                Button("Add Connection…") { draft = ConnectionDraft() }
                    .accessibilityIdentifier("AddConnection")
            }
            if let problem = model.databaseProblem {
                Section {
                    Text(problem).accessibilityIdentifier("DatabaseProblem")
                }
            }
            Section {
                Text("A note names a connection with `connection: name` in its front matter, and that name means nothing on another Mac. A new connection is read-only, and a server off this Mac needs TLS. With an SSH host, Margin runs your own `ssh` to it, and Host is the database's address as that host reaches it.")
                    .foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
        .sheet(item: $draft) { start in
            ConnectionEditor(model: model, draft: start, saved: model.connections.contains { $0.id == start.id }) { draft = nil }
        }
    }
}

private struct ConnectionEditor: View {
    let model: SettingsModel
    @State var draft: ConnectionDraft
    /// An edit, so an empty password field keeps the one in the Keychain.
    let saved: Bool
    let close: () -> Void
    @State private var result: String?
    @State private var problem: String?

    var body: some View {
        Form {
            TextField("Name", text: $draft.name)
                .accessibilityIdentifier("ConnectionName")
            Picker("Engine", selection: $draft.engine) {
                ForEach(DatabaseEngine.allCases, id: \.self) { Text($0.title).tag($0) }
            }
            .accessibilityIdentifier("ConnectionEngine")
            if draft.engine == .sqlite {
                LabeledContent("File") {
                    HStack {
                        TextField("File", text: $draft.database)
                            .labelsHidden()
                            .accessibilityIdentifier("ConnectionFile")
                        Button("Choose…") {
                            if let path = model.chooseDatabaseFile() { draft.database = path }
                        }
                    }
                }
            } else {
                TextField("Host", text: $draft.host, prompt: Text("db.example.com"))
                    .accessibilityIdentifier("ConnectionHost")
                TextField("Port", text: $draft.port, prompt: Text(draft.engine.defaultPort.map(String.init) ?? ""))
                    .accessibilityIdentifier("ConnectionPort")
                TextField("Database", text: $draft.database)
                    .accessibilityIdentifier("ConnectionDatabase")
                TextField("User", text: $draft.user)
                    .accessibilityIdentifier("ConnectionUser")
                SecureField("Password", text: $draft.password, prompt: saved ? Text("Saved") : nil)
                    .accessibilityIdentifier("ConnectionPassword")
                TextField("SSH host", text: $draft.ssh, prompt: Text("None"))
                    .accessibilityIdentifier("ConnectionSSH")
            }
            Picker("Environment", selection: $draft.environment) {
                ForEach(DatabaseEnvironment.allCases, id: \.self) { Text($0.title).tag($0) }
            }
            .accessibilityIdentifier("ConnectionEnvironment")
            Toggle("Allow writes", isOn: $draft.allowWrites)
                .accessibilityIdentifier("ConnectionWrites")
            if let warning = draft.writesWarning {
                Text(warning).foregroundStyle(.secondary)
            }
            if let line = problem ?? result {
                Text(line).accessibilityIdentifier("ConnectionResult")
            }
            HStack {
                Button("Test") {
                    problem = nil
                    Task { result = await model.testConnection(draft) }
                }
                .accessibilityIdentifier("TestConnection")
                Spacer()
                Button("Cancel", action: close)
                Button("Save") {
                    problem = model.saveConnection(draft)
                    if problem == nil { close() }
                }
                .keyboardShortcut(.defaultAction)
                .accessibilityIdentifier("SaveConnection")
            }
        }
        .formStyle(.grouped)
        .frame(width: 420)
        // The grouped form scrolls, and a sheet sized to its scroll view hid Password, Test and
        // Save below the fold on a short Settings window (M27.8). It takes its full height.
        .fixedSize(horizontal: false, vertical: true)
    }
}
