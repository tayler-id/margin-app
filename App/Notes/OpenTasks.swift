import Foundation

/// The open tasks in a note's text (M24.24), read as the index's `has:todo` reads them.
enum OpenTasks {
    /// How many tasks Open Tasks reads before it stops, after the note that reached it. The seeded
    /// corpus holds 47,818 in 4,839 notes, which took 3.2 s to read and no list can show.
    static let limit = 500

    /// The open tasks in `notes` the index marks as holding one, newest note first and then by
    /// name, read until `limit` tasks are held, with the count of marked notes left unread. A note
    /// the store cannot read is left out.
    static func list(among notes: [NoteMeta], index: NoteIndex, store: NoteStore, limit: Int = limit) async -> TaskList {
        let marked = Set(await index.notes(of: .openTasks))
        let order = notes.filter { marked.contains($0.id) }.sorted { $0.modified != $1.modified ? $0.modified > $1.modified : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        var found: [TaskNote] = []
        var held = 0
        var read = 0
        for meta in order where held < limit {
            read += 1
            guard let note = try? await store.peek(meta.id) else { continue }
            let tasks = find(in: note.text)
            held += tasks.count
            if !tasks.isEmpty { found.append(TaskNote(id: meta.id, title: meta.title, folder: meta.folder, tasks: tasks)) }
        }
        return TaskList(notes: found, more: order.count - read)
    }

    /// Each `- [ ]` task with words, in order, outside front matter and fenced code, with the
    /// last heading above it as the index reads headings. Lines count from 1.
    static func find(in text: String) -> [TaskItem] {
        rows(in: text).map(\.task)
    }

    /// The UTF-16 offset of the words of the open task `text` nearest `line`, as the page counts
    /// offsets, or nil when the note holds no such open task.
    static func offset(of text: String, near line: Int, in note: String) -> Int? {
        let nearest = rows(in: note).filter { $0.task.text == text }.min { abs($0.task.line - line) < abs($1.task.line - line) }
        return nearest.map { note.utf16.distance(from: note.startIndex, to: $0.words) }
    }

    private static func rows(in text: String) -> [(task: TaskItem, words: String.Index)] {
        let headings = IndexedNote.headingLines(in: text)
        let body = FrontMatter.split(text).body
        var line = text[..<body.startIndex].filter { $0 == "\n" || $0 == "\r\n" }.count
        var next = 0
        var heading: Substring?
        var fence: Substring?
        var found: [(task: TaskItem, words: String.Index)] = []
        for row in FrontMatter.lines(body) {
            line += 1
            while next < headings.count, headings[next].startIndex < row.startIndex {
                heading = headings[next]
                next += 1
            }
            let trimmed = row.drop { $0 == " " }
            if let open = fence {
                if trimmed.hasPrefix(open) { fence = nil }
                continue
            }
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                fence = trimmed.prefix(3)
                continue
            }
            guard NoteKinds.task(row) == true, let box = row.range(of: "[ ]") else { continue }
            let words = row[box.upperBound...].drop { $0 == " " || $0 == "\t" }
            guard !words.isEmpty else { continue }
            found.append((TaskItem(line: line, text: String(words), heading: heading.map(String.init)), words.startIndex))
        }
        return found
    }
}
