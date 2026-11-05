import FoundationModels
import Foundation
func rss() -> Double {
    var info = task_vm_info_data_t(); var n = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size/MemoryLayout<integer_t>.size)
    let r = withUnsafeMutablePointer(to:&info){ $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)){ task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &n) } }
    return r == KERN_SUCCESS ? Double(info.phys_footprint)/1_048_576 : -1
}
let note = "Margin is a menu bar notebook. teh user writes notes quick and it dont get in the way. Notes save as plain files that other apps can open."
@main struct M { static func main() async throws {
print(String(format:"footprint before %.1f MB", rss()))
let t0 = Date()
let session = LanguageModelSession(instructions: "You edit prose. Return only the corrected text, with the same Markdown.")
var first: Double? = nil; var out = ""
for try await part in session.streamResponse(to: "Fix the grammar:\n\n\(note)") {
    if first == nil { first = Date().timeIntervalSince(t0) }
    out = part.content
}
print(String(format:"first token %.2f s, total %.2f s", first ?? -1, Date().timeIntervalSince(t0)))
print(String(format:"footprint after %.1f MB", rss()))
print("output:", out)
}}
