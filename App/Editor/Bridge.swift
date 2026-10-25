import Foundation

// Mirrors web/src/bridge/protocol.ts. bridge/fixtures/ holds one JSON file per message, and
// AppTests/BridgeFixtureTests.swift and web/src/bridge/protocol.test.ts both decode them.

enum Profile: String, Codable, Sendable { case commonmark, github, obsidian, pandoc, multimarkdown, all }

enum FontFamily: String, Codable, Sendable { case system, monospaced, serif }

struct TextSelection: Codable, Equatable, Sendable {
    var anchor: Int
    var head: Int
}

struct EditorSettings: Codable, Equatable, Sendable {
    var fontFamily: FontFamily
    var fontSize: Double
    /// Characters per line; nil means no limit.
    var maxLineWidth: Int?
    var lineNumbers: Bool
    var spellCheck: Bool
    var remoteImages: Bool
}

struct OpenDocument: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
    var profile: Profile
    var selection: TextSelection?
    var scrollTop: Double?
    var highlightTerms: [String]?
    /// Why the note is read-only, shown as a banner. Nil when it can be edited.
    var readOnly: String?
}

struct ApplyExternalText: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}

struct SetMode: Codable, Equatable, Sendable { var mode: EditorMode }
struct SetSettings: Codable, Equatable, Sendable { var settings: EditorSettings }
struct RunCommand: Codable, Equatable, Sendable { var name: String }

enum NativeToWeb: Equatable, Sendable {
    case openDocument(OpenDocument)
    case applyExternalText(ApplyExternalText)
    case flush
    case setMode(SetMode)
    case setSettings(SetSettings)
    case runCommand(RunCommand)
}

struct Ready: Codable, Equatable, Sendable { var bundleHash: String }

struct Save: Codable, Equatable, Sendable {
    var id: NoteID
    var version: Int
    var text: String
}

struct OpenLink: Codable, Equatable, Sendable { var href: String }

struct OpenWikiLink: Codable, Equatable, Sendable {
    var target: String
    var create: Bool
}

struct PasteImage: Codable, Equatable, Sendable {
    var mime: String
    var base64: String
}

struct Perf: Codable, Equatable, Sendable {
    var name: String
    var ms: Double
}

enum WebToNative: Equatable, Sendable {
    case ready(Ready)
    case save(Save)
    case openLink(OpenLink)
    case openWikiLink(OpenWikiLink)
    case pasteImage(PasteImage)
    case perf(Perf)
}

/// The reply to flush. The page answers null when nothing is open.
struct FlushResult: Codable, Equatable, Sendable {
    var id: NoteID
    var version: Int
    var text: String
}

/// The reply to pasteImage.
struct PasteImageResult: Codable, Equatable, Sendable { var relativePath: String }

private enum TypeKey: String, CodingKey { case type }

private func unknownType(_ type: String, in decoder: Decoder) -> DecodingError {
    DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "unknown message type \(type)"))
}

extension NativeToWeb: Codable {
    init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: TypeKey.self).decode(String.self, forKey: .type)
        switch type {
        case "openDocument": self = .openDocument(try OpenDocument(from: decoder))
        case "applyExternalText": self = .applyExternalText(try ApplyExternalText(from: decoder))
        case "flush": self = .flush
        case "setMode": self = .setMode(try SetMode(from: decoder))
        case "setSettings": self = .setSettings(try SetSettings(from: decoder))
        case "runCommand": self = .runCommand(try RunCommand(from: decoder))
        default: throw unknownType(type, in: decoder)
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: TypeKey.self)
        switch self {
        case .openDocument(let payload):
            try container.encode("openDocument", forKey: .type)
            try payload.encode(to: encoder)
        case .applyExternalText(let payload):
            try container.encode("applyExternalText", forKey: .type)
            try payload.encode(to: encoder)
        case .flush:
            try container.encode("flush", forKey: .type)
        case .setMode(let payload):
            try container.encode("setMode", forKey: .type)
            try payload.encode(to: encoder)
        case .setSettings(let payload):
            try container.encode("setSettings", forKey: .type)
            try payload.encode(to: encoder)
        case .runCommand(let payload):
            try container.encode("runCommand", forKey: .type)
            try payload.encode(to: encoder)
        }
    }
}

extension WebToNative: Codable {
    init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: TypeKey.self).decode(String.self, forKey: .type)
        switch type {
        case "ready": self = .ready(try Ready(from: decoder))
        case "save": self = .save(try Save(from: decoder))
        case "openLink": self = .openLink(try OpenLink(from: decoder))
        case "openWikiLink": self = .openWikiLink(try OpenWikiLink(from: decoder))
        case "pasteImage": self = .pasteImage(try PasteImage(from: decoder))
        case "perf": self = .perf(try Perf(from: decoder))
        default: throw unknownType(type, in: decoder)
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: TypeKey.self)
        switch self {
        case .ready(let payload):
            try container.encode("ready", forKey: .type)
            try payload.encode(to: encoder)
        case .save(let payload):
            try container.encode("save", forKey: .type)
            try payload.encode(to: encoder)
        case .openLink(let payload):
            try container.encode("openLink", forKey: .type)
            try payload.encode(to: encoder)
        case .openWikiLink(let payload):
            try container.encode("openWikiLink", forKey: .type)
            try payload.encode(to: encoder)
        case .pasteImage(let payload):
            try container.encode("pasteImage", forKey: .type)
            try payload.encode(to: encoder)
        case .perf(let payload):
            try container.encode("perf", forKey: .type)
            try payload.encode(to: encoder)
        }
    }
}
