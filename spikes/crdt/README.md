# CRDT spike (M31.1)

Throwaway. It answers which CRDT Margin's shared notes should hold a note's text in: Automerge or Yjs. `spike.mjs` loads each of the 24 notes under `web/fixtures/flavors/` into one library as text, saves and loads it, and checks the text comes back byte for byte. It then forks two replicas from one saved state, edits both at once, an insert near the start and a deletion in the middle on one and an insert and an append on the other, merges each into the other, and checks both hold every edit and agree. Last it measures the 10 MB note `tools/perf-app.sh` opens, made the same way.

    npm ci --ignore-scripts
    node --expose-gc spike.mjs yjs ../../web/fixtures/flavors > result-yjs.json
    node --expose-gc spike.mjs automerge ../../web/fixtures/flavors > result-automerge.json

The packages are pinned exactly, each published at least 14 days before 2026-11-20: `@automerge/automerge` 3.5.0, `yjs` 13.6.33, and through an override `lib0` 0.2.119, since Yjs's range took 0.2.120, published 2026-11-09.

## Result

The pick is Yjs.

| | Yjs 13.6.33 | Automerge 3.5.0 |
| --- | --- | --- |
| Fixture notes back byte for byte | 24 of 24 | 24 of 24 |
| Fixture notes merged with both replicas' edits, both agreeing | 24 of 24 | 24 of 24 |
| 10 MB note, made from its text | 0 ms | 6,579 ms |
| 10 MB note, memory to hold it | 0.5 MB more resident | 3,228 MB more resident |
| 10 MB note, saved | 9 ms, 10,485,858 bytes | 38 ms, 414,857 bytes |
| 10 MB note, loaded | 1 ms | 3,759 ms |
| 10 MB note, two replicas edited and merged both ways | 66 ms | 13,171 ms |
| 10 MB note, 1,000 single-character edits | 7 ms, all done | stopped at edit 511 with "Module terminated", 4,059 MB resident |
| 10 MB note, saved after the 1,000 edits | 10,518,209 bytes | none, it had stopped |

Automerge's WebAssembly module has a 4 GB address space, and the 10 MB note took 3.2 GB of it before the first edit, so editing ran it out. Its saved history is far smaller, 0.4 MB against 10.5 MB, since it compresses. Yjs holds the text it was given as one string until an edit splits it, which is why making it cost nothing, and a note typed in piece by piece costs more. Margin's notes are text files, so the history is a cache beside the file and its size matters less than holding the largest note Margin opens.

Yjs also has the CodeMirror 6 binding `y-codemirror.next` from its own authors, which M31.3 would use.
