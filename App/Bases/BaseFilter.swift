import Foundation

/// A base's filter as the page sends it: `and`, `or` and `not` lists, and tests written as text (D30).
indirect enum BaseFilter: Equatable, Sendable {
    case and([BaseFilter]), or([BaseFilter]), not([BaseFilter]), test(String)
}

/// A note as a filter sees it.
struct BaseNote: Equatable, Sendable {
    var name: String
    var folder: String
    var modified: Date
    var properties: NoteProperties
}

/// Which notes a filter holds, or the tests it could not read, in which case it holds none.
struct BaseMatch: Equatable, Sendable {
    var notes: [String] = []
    var unreadable: [String] = []
}

/// Runs a base's filter over notes. docs/bases.md lists what a test may hold. A test Margin cannot
/// read holds no notes rather than every note, so a base never shows what its filter meant to hide.
enum BaseEvaluator {
    static func evaluate(_ filter: BaseFilter?, over notes: [BaseNote], today: String, timeZone: TimeZone = .current) -> BaseMatch {
        let found = select(filter, over: notes, today: today, timeZone: timeZone)
        return BaseMatch(notes: found.indices.map { notes[$0].name }, unreadable: found.unreadable)
    }

    /// The positions of the notes a filter holds, as two notes in two folders can share a name.
    static func select(_ filter: BaseFilter?, over notes: [BaseNote], today: String, timeZone: TimeZone = .current) -> (indices: [Int], unreadable: [String]) {
        guard let filter else { return (Array(notes.indices), []) }
        var parsed: [String: Expression] = [:]
        var unreadable: [String] = []
        for test in tests(in: filter) where parsed[test] == nil && !unreadable.contains(test) {
            if let expression = Parser.parse(test) { parsed[test] = expression } else { unreadable.append(test) }
        }
        guard unreadable.isEmpty else { return ([], unreadable) }
        let context = Context(today: today, timeZone: timeZone)
        return (notes.indices.filter { holds(filter, notes[$0], parsed, context) }, [])
    }

    private static func tests(in filter: BaseFilter) -> [String] {
        switch filter {
        case .test(let text): [text]
        case .and(let list), .or(let list), .not(let list): list.flatMap(tests)
        }
    }

    private static func holds(_ filter: BaseFilter, _ note: BaseNote, _ parsed: [String: Expression], _ context: Context) -> Bool {
        switch filter {
        case .test(let text): parsed[text].map { $0.value(note, context).truthy } ?? false
        case .and(let list): list.allSatisfy { holds($0, note, parsed, context) }
        case .or(let list): list.contains { holds($0, note, parsed, context) }
        case .not(let list): !list.contains { holds($0, note, parsed, context) }
        }
    }

    struct Context {
        let today: String
        let timeZone: TimeZone

        /// The note's last change as local ISO text, so it compares with a day such as `2026-11-07`.
        func stamp(_ date: Date) -> String {
            let format = DateFormatter()
            format.locale = Locale(identifier: "en_US_POSIX")
            format.timeZone = timeZone
            format.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
            return format.string(from: date)
        }
    }

    /// What a test's parts read as. Text that looks like a day is a date, as a property's is.
    enum Value: Equatable {
        case none, text(String), number(Double), bool(Bool), date(String), list([Value])

        init(_ property: PropertyValue?) {
            switch property {
            case nil: self = .none
            case .text(let text): self = .text(text)
            case .number(let number): self = .number(number)
            case .bool(let flag): self = .bool(flag)
            case .date(let day): self = .date(day)
            case .list(let items): self = .list(items.map { Value($0) })
            }
        }

        var truthy: Bool {
            switch self {
            case .none: false
            case .bool(let flag): flag
            case .number(let number): number != 0
            case .text(let text), .date(let text): !text.isEmpty
            case .list(let items): !items.isEmpty
            }
        }

        /// Two values compare when they are of one kind. A date compares with text written as a date.
        func ordered(_ other: Value) -> ComparisonResult? {
            switch (self, other) {
            case (.number(let a), .number(let b)): a < b ? .orderedAscending : a > b ? .orderedDescending : .orderedSame
            case (.text(let a), .text(let b)), (.date(let a), .date(let b)), (.date(let a), .text(let b)), (.text(let a), .date(let b)):
                a < b ? .orderedAscending : a > b ? .orderedDescending : .orderedSame
            case (.bool(let a), .bool(let b)): a == b ? .orderedSame : nil
            default: nil
            }
        }
    }

    indirect enum Expression {
        case literal(Value)
        case property(String)
        case file(String)
        case today
        case hasTag([String])
        case inFolder(String)
        case contains(Expression, Expression)
        case compare(Expression, String, Expression)
        case and(Expression, Expression), or(Expression, Expression), not(Expression)

        func value(_ note: BaseNote, _ context: Context) -> Value {
            switch self {
            case .literal(let value): return value
            case .property(let key): return Value(note.properties.properties[key])
            case .file("name"): return .text(note.name)
            case .file("folder"): return .text(note.folder)
            case .file("mtime"): return .date(context.stamp(note.modified))
            case .file("tags"): return .list(note.properties.tags.map { .text($0) })
            case .file: return .none
            case .today: return .date(context.today)
            case .hasTag(let wanted):
                let held = note.properties.tags.map { $0.lowercased() }
                return .bool(wanted.contains { tag in held.contains { $0 == tag || $0.hasPrefix(tag + "/") } })
            case .inFolder(let folder):
                return .bool(folder.isEmpty || note.folder == folder || note.folder.hasPrefix(folder + "/"))
            case .contains(let whole, let part):
                switch (whole.value(note, context), part.value(note, context)) {
                case (.list(let items), let one): return .bool(items.contains { $0.ordered(one) == .orderedSame })
                case (.text(let text), .text(let piece)): return .bool(text.localizedCaseInsensitiveContains(piece))
                default: return .bool(false)
                }
            case .compare(let left, let op, let right):
                let a = left.value(note, context)
                let b = right.value(note, context)
                if op == "!=" { return .bool(a.ordered(b) != .orderedSame) }
                guard let order = a.ordered(b) else { return .bool(false) }
                switch op {
                case "==": return .bool(order == .orderedSame)
                case "<": return .bool(order == .orderedAscending)
                case "<=": return .bool(order != .orderedDescending)
                case ">": return .bool(order == .orderedDescending)
                default: return .bool(order != .orderedAscending)
                }
            case .and(let a, let b): return .bool(a.value(note, context).truthy && b.value(note, context).truthy)
            case .or(let a, let b): return .bool(a.value(note, context).truthy || b.value(note, context).truthy)
            case .not(let a): return .bool(!a.value(note, context).truthy)
            }
        }
    }

    /// Reads one test. Anything outside docs/bases.md's list, or anything left over, makes it unreadable.
    struct Parser {
        enum Token: Equatable { case word(String), text(String), number(Double), symbol(String) }

        private var tokens: [Token]
        private var at = 0

        static func parse(_ test: String) -> Expression? {
            guard let tokens = tokenize(test) else { return nil }
            var parser = Parser(tokens: tokens)
            guard let expression = parser.or(), parser.at == tokens.count else { return nil }
            return expression
        }

        private init(tokens: [Token]) {
            self.tokens = tokens
        }

        private static func tokenize(_ test: String) -> [Token]? {
            var tokens: [Token] = []
            var rest = Substring(test)
            while let first = rest.first {
                if first.isWhitespace {
                    rest = rest.dropFirst()
                } else if first == "\"" || first == "'" {
                    var text = ""
                    var index = rest.index(after: rest.startIndex)
                    var closed = false
                    while index < rest.endIndex {
                        let character = rest[index]
                        if character == "\\", rest.index(after: index) < rest.endIndex {
                            index = rest.index(after: index)
                            text.append(rest[index])
                        } else if character == first {
                            closed = true
                            break
                        } else {
                            text.append(character)
                        }
                        index = rest.index(after: index)
                    }
                    guard closed else { return nil }
                    tokens.append(.text(text))
                    rest = rest[rest.index(after: index)...]
                } else if first.isNumber || (first == "-" && rest.dropFirst().first?.isNumber == true && !(tokens.last.map(Self.endsOperand) ?? false)) {
                    let digits = rest.prefix { $0.isNumber || $0 == "." || $0 == "-" }
                    guard let number = Double(digits) else { return nil }
                    tokens.append(.number(number))
                    rest = rest.dropFirst(digits.count)
                } else if first.isLetter || first == "_" {
                    let word = rest.prefix { $0.isLetter || $0.isNumber || $0 == "_" }
                    tokens.append(.word(String(word)))
                    rest = rest.dropFirst(word.count)
                } else if let symbol = ["==", "!=", "<=", ">=", "&&", "||"].first(where: { rest.hasPrefix($0) }) {
                    tokens.append(.symbol(symbol))
                    rest = rest.dropFirst(2)
                } else if "<>!().,[]".contains(first) {
                    tokens.append(.symbol(String(first)))
                    rest = rest.dropFirst()
                } else {
                    return nil
                }
            }
            return tokens
        }

        private static func endsOperand(_ token: Token) -> Bool {
            switch token {
            case .word, .text, .number: true
            case .symbol(let symbol): symbol == ")" || symbol == "]"
            }
        }

        private var next: Token? { at < tokens.count ? tokens[at] : nil }

        private mutating func take(_ symbol: String) -> Bool {
            guard next == .symbol(symbol) else { return false }
            at += 1
            return true
        }

        private mutating func or() -> Expression? {
            guard var left = and() else { return nil }
            while take("||") {
                guard let right = and() else { return nil }
                left = .or(left, right)
            }
            return left
        }

        private mutating func and() -> Expression? {
            guard var left = unary() else { return nil }
            while take("&&") {
                guard let right = unary() else { return nil }
                left = .and(left, right)
            }
            return left
        }

        private mutating func unary() -> Expression? {
            if take("!") { return unary().map { .not($0) } }
            guard let left = operand() else { return nil }
            for op in ["==", "!=", "<=", ">=", "<", ">"] where take(op) {
                guard let right = operand() else { return nil }
                return .compare(left, op, right)
            }
            return left
        }

        private mutating func strings() -> [String]? {
            guard take("(") else { return nil }
            var found: [String] = []
            repeat {
                guard case .text(let text)? = next else { return nil }
                at += 1
                found.append(text)
            } while take(",")
            return take(")") ? found : nil
        }

        private mutating func operand() -> Expression? {
            if take("(") {
                guard let inner = or(), take(")") else { return nil }
                return inner
            }
            guard let token = next else { return nil }
            at += 1
            let base: Expression
            switch token {
            case .text(let text): base = .literal(text.wholeMatch(of: /\d{4}-\d{2}-\d{2}/) != nil ? .date(text) : .text(text))
            case .number(let number): base = .literal(.number(number))
            case .symbol: return nil
            case .word("true"): base = .literal(.bool(true))
            case .word("false"): base = .literal(.bool(false))
            case .word("today"):
                guard take("("), take(")") else { return nil }
                base = .today
            case .word("file"):
                guard take("."), case .word(let field)? = next else { return nil }
                at += 1
                switch field {
                case "hasTag":
                    guard let tags = strings(), !tags.isEmpty else { return nil }
                    base = .hasTag(tags.map { $0.drop { $0 == "#" }.lowercased() })
                case "inFolder":
                    guard let folders = strings(), folders.count == 1, let folder = folders.first else { return nil }
                    base = .inFolder(folder)
                case "name", "folder", "mtime", "tags": base = .file(field)
                default: return nil
                }
            case .word("note"):
                if take(".") {
                    guard case .word(let key)? = next else { return nil }
                    at += 1
                    base = .property(key)
                } else if take("[") {
                    guard case .text(let key)? = next else { return nil }
                    at += 1
                    guard take("]") else { return nil }
                    base = .property(key)
                } else {
                    return nil
                }
            case .word(let key):
                guard next != .symbol("(") else { return nil }
                base = .property(key)
            }
            if take(".") {
                guard next == .word("contains") else { return nil }
                at += 1
                guard take("("), let part = operand(), take(")") else { return nil }
                return .contains(base, part)
            }
            return base
        }
    }
}

/// The page's request for a base's rows, and native's answer, as the bridge carries them (M28.5).
/// A .base file as the folder menu lists it.
struct SavedSearch: Equatable, Sendable {
    let id: NoteID
    let title: String
}

struct EvaluateBase: Codable, Equatable, Sendable {
    var filter: BaseFilter?
    var columns: [String]
}

struct BaseRow: Codable, Equatable, Sendable {
    var id: String
    /// Each asked column the note has a value for.
    var values: [String: PropertyValue]
}

struct BaseRows: Codable, Equatable, Sendable {
    var rows: [BaseRow] = []
    var unreadable: [String] = []
}

extension BaseFilter: Codable {
    private enum Key: String, CodingKey { case and, or, not, test }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        guard let key = box.allKeys.first, box.allKeys.count == 1 else { throw DecodingError.dataCorrupted(.init(codingPath: box.codingPath, debugDescription: "a filter has one key")) }
        switch key {
        case .and: self = .and(try box.decode([BaseFilter].self, forKey: key))
        case .or: self = .or(try box.decode([BaseFilter].self, forKey: key))
        case .not: self = .not(try box.decode([BaseFilter].self, forKey: key))
        case .test: self = .test(try box.decode(String.self, forKey: key))
        }
    }

    func encode(to encoder: any Encoder) throws {
        var box = encoder.container(keyedBy: Key.self)
        switch self {
        case .and(let list): try box.encode(list, forKey: .and)
        case .or(let list): try box.encode(list, forKey: .or)
        case .not(let list): try box.encode(list, forKey: .not)
        case .test(let text): try box.encode(text, forKey: .test)
        }
    }
}
