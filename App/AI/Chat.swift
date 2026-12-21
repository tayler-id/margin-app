import Foundation

/// One turn of a chat: what the user asked, or what the model answered (M41.3, D32).
struct ChatTurn: Codable, Equatable, Sendable {
    enum Role: String, Codable, Sendable { case user, assistant }
    let role: Role
    let text: String
    /// The notes that went with an answer's turn, by path, which its quotes are checked against (M41.5).
    var notes: [String]?
    /// The web pages an answer cites (M41.20).
    var sources: [AIPage]?
}

/// A chat as it is saved, one JSON file a chat under Application Support's `Margin/Chats/`.
struct Chat: Codable, Equatable, Sendable {
    let id: UUID
    var title: String
    var updated: Date
    var turns: [ChatTurn]

    /// A change is asked for in Aider's search and replace form, which names the exact text it
    /// replaces, so Apply puts it in one place or says why it cannot (M41.5).
    static let instructions = "You answer questions about the user's Markdown notes in a chat. Use the notes given, and when they do not hold the answer, say exactly \"The notes given do not say.\" After each claim from a note, cite it as [[Note#Heading]] followed by a short exact quote in double quotes. To suggest a change to the open note, write a line <<<<<<< SEARCH, then the note's text exactly as it is now, then a line =======, then the text as it should read, then a line >>>>>>> REPLACE. Quote enough of the note that its text appears there only once."
}

/// Which earlier turns go with a turn on this Mac, whose model reads 4,096 tokens a session.
enum ChatWindow {
    /// The newest turns whose tokens fit `budget`, starting on a turn of the user's so a reply
    /// never goes without its question, and how many older turns were left out.
    static func fit(_ turns: [ChatTurn], budget: Int, tokens: (String) -> Int) -> (kept: [ChatTurn], dropped: Int) {
        var used = 0
        var start = turns.count
        while start > 0 {
            let cost = tokens(turns[start - 1].text)
            guard used + cost <= budget else { break }
            used += cost
            start -= 1
        }
        while start < turns.count, turns[start].role != .user { start += 1 }
        return (Array(turns[start...]), start)
    }

    /// The line the pane shows under a turn that left earlier turns out.
    static func leftOut(_ count: Int) -> String? {
        switch count {
        case 0: nil
        case 1: "1 earlier turn did not fit on this Mac and was left out."
        default: "\(count) earlier turns did not fit on this Mac and were left out."
        }
    }
}

/// Saves and lists chats. A file that is not a chat is skipped, never deleted.
struct ChatStore: Sendable {
    let folder: URL

    static var standardFolder: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/Chats")
    }

    private func file(_ id: UUID) -> URL {
        folder.appendingPathComponent("\(id.uuidString).json")
    }

    func save(_ chat: Chat) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        try encoder.encode(chat).write(to: file(chat.id), options: .atomic)
    }

    func load(_ id: UUID) throws -> Chat? {
        guard let data = try? Data(contentsOf: file(id)) else { return nil }
        return try Self.decoder.decode(Chat.self, from: data)
    }

    /// The newest `limit` chats by when they last changed.
    func recent(limit: Int) -> [Chat] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        let chats = files.filter { $0.pathExtension == "json" }.compactMap { (try? Data(contentsOf: $0)).flatMap { try? Self.decoder.decode(Chat.self, from: $0) } }
        return Array(chats.sorted { $0.updated > $1.updated }.prefix(limit))
    }

    private static var decoder: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}
