# Semantic search spike

Throwaway. It answers M26.9's one question: does `NLContextualEmbedding` find passages exact search misses, with the memory budget intact?

Run it with `swiftc -O -parse-as-library spikes/semantic/main.swift -o build/semantic/run`, then `build/semantic/run <corpus folder> 1000`, using `make corpus` for the folder. It shows no window.

## Result

Yes, so M26.9 built it.

| Check | Reading |
| --- | --- |
| Model | English, 512 dimensions, 256 tokens at most, assets already on this Mac |
| Load | 52 to 707 ms |
| Footprint the model adds | 16.4 MB |
| Footprint with 1,000 notes embedded | 29.6 MB in all |
| Vectors for 5,000 notes | 9.8 MB as Float32 |
| Embedding | 20.8 ms a note, so about 104 s for 5,000 at one vector each |
| Query over 5,000 vectors | 8.6 ms median, 9.4 ms worst |
| 12 reworded questions, exact search | reaches 0 |
| The same, among 12 passages | right passage first for 4, in the top 3 for 8 |
| The same, among 1,012 notes | first for 4, top 3 for 8, top 10 for 8 |

Memory stands at 89 MB against a 200 MB budget (`docs/perf.md`), so 30 MB or so fits.

## What to distrust

- Twelve questions I wrote myself are a small sample, and four of them never came close, including "how did sales do", which ranked last.
- The 1,012-note figure flatters it. The corpus is seeded filler, so the other notes rarely sit near a real question. Real notes on similar subjects will crowd the results.
- It sees only a section's first 256 tokens.
- The first run read 176 MB, which looked like the model. It was results held until the autorelease pool drained. `ContextualEmbedder` drains one per note.
