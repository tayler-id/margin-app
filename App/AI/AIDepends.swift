import Foundation

/// `depends: [[Spec]]` in a note's front matter (SPEC "AI").
enum AIDepends {
    private static func links(in line: some StringProtocol) -> [String] {
        String(line).matches(of: /\[\[([^\]#|]+)/).map { String($0.output.1).trimmingCharacters(in: .whitespaces) }
    }

    /// The notes a note names, on the `depends:` line or in the list under it, or in TOML front
    /// matter on the `depends =` line and the array lines under it (M26-P2-4).
    static func targets(in text: String) -> [String] {
        let lines = text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).map { line in
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            return trimmed == "---" || trimmed == "+++" ? trimmed : String(line)
        }
        if lines.first == "+++" { return toml(lines) }
        guard lines.first == "---", let end = lines.dropFirst().firstIndex(of: "---") else { return [] }
        var found: [String] = []
        var underKey = false
        for line in lines[1..<end] {
            if line.lowercased().hasPrefix("depends:") {
                found += links(in: line)
                underKey = true
            } else if underKey, line.hasPrefix(" ") || line.hasPrefix("-") {
                found += links(in: line)
            } else {
                underKey = false
            }
        }
        return found
    }

    private static func toml(_ lines: [String]) -> [String] {
        guard let end = lines.dropFirst().firstIndex(of: "+++") else { return [] }
        var found: [String] = []
        var inArray = false
        for line in lines[1..<end] {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.lowercased().range(of: #"^depends\s*="#, options: .regularExpression) != nil {
                found += links(in: trimmed)
                // An array that opens on this line and closes on a later one.
                let value = trimmed.split(separator: "=", maxSplits: 1).last?.trimmingCharacters(in: .whitespaces) ?? ""
                inArray = value.hasPrefix("[") && !value.hasPrefix("[[") && !value.hasSuffix("]")
            } else if inArray {
                found += links(in: trimmed)
                if trimmed.hasPrefix("]") || trimmed.hasSuffix("]") && !trimmed.hasSuffix("]]") { inArray = false }
            }
        }
        return found
    }
}
