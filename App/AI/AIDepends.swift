import Foundation

/// `depends: [[Spec]]` in a note's front matter (SPEC "AI").
enum AIDepends {
    private static func links(in line: some StringProtocol) -> [String] {
        String(line).matches(of: /\[\[([^\]#|]+)/).map { String($0.output.1).trimmingCharacters(in: .whitespaces) }
    }

    /// The notes a note names, on the `depends:` line or in the list under it.
    static func targets(in text: String) -> [String] {
        let lines = text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) == "---" ? "---" : String($0) }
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
}
