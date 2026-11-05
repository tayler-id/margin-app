import FoundationModels
@main struct M { static func main() async throws {
  let m = SystemLanguageModel.default
  if #available(macOS 26.4, *) {
    print("contextSize", m.contextSize)
    let long = String(repeating: "Margin saves each note as a plain file, and the note list follows the folder on disk. ", count: 400)
    print("words", long.split(separator: " ").count, "tokens", try await m.tokenCount(for: Prompt(long)))
    do { let s = LanguageModelSession(); _ = try await s.respond(to: "Shorten: " + long); print("long ok") } catch { print("long failed:", String(describing: error).prefix(100)) }
  }
}}
