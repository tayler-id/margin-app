import Foundation

struct SSEEvent: Equatable, Sendable {
    let name: String?
    let data: String
}

/// Server-sent events from a byte stream, one byte at a time, since a chunk can end inside a line
/// or inside a character.
struct SSEParser {
    private var line: [UInt8] = []
    private var name: String?
    private var data: [String] = []
    private var afterReturn = false

    mutating func feed(_ byte: UInt8) -> SSEEvent? {
        let newline = UInt8(ascii: "\n")
        let carriageReturn = UInt8(ascii: "\r")
        defer { afterReturn = byte == carriageReturn }
        if byte == newline && afterReturn { return nil }
        guard byte == newline || byte == carriageReturn else {
            line.append(byte)
            return nil
        }
        return endLine()
    }

    /// The stream ended, which also ends an event with no blank line after it.
    mutating func finish() -> SSEEvent? {
        if !line.isEmpty { _ = endLine() }
        return dispatch()
    }

    private mutating func endLine() -> SSEEvent? {
        let text = String(decoding: line, as: UTF8.self)
        line = []
        if text.isEmpty { return dispatch() }
        let parts = text.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
        let value = parts.count > 1 ? String(parts[1].hasPrefix(" ") ? parts[1].dropFirst() : parts[1]) : ""
        switch parts[0] {
        case "event": name = value
        case "data": data.append(value)
        default: break
        }
        return nil
    }

    private mutating func dispatch() -> SSEEvent? {
        defer {
            name = nil
            data = []
        }
        return data.isEmpty ? nil : SSEEvent(name: name, data: data.joined(separator: "\n"))
    }
}
