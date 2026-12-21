# On-device model spike

Throwaway. It answers one question for AI in Margin: can Apple's on-device model do the work without using Margin's memory budget? `docs/next/feature-plan.md` had said a local model would not fit the 200 MB budget.

Run either probe with `swiftc -parse-as-library -o /tmp/probe speed.swift && /tmp/probe`. Neither puts a window on screen.

## Result

It fits. The model runs in a system process, not in the app that calls it, so the old claim was wrong. It holds passages, not long notes. Measured on 2026-11-05 on macOS 26.5.1 and an Apple M5 Pro, in one run each.

| Check | Reading |
| --- | --- |
| `SystemLanguageModel.default.availability` | available |
| Supported languages | 23 |
| `contextSize` | 4,096 tokens |
| Probe's own footprint before and after one reply | 1.9 MB, 8.0 MB |
| First text, whole reply, for a 28-word passage | 0.74 s, 1.00 s |
| A 6,800-word section | 7,610 tokens, failed with `exceededContextWindowSize` |
| Process that ran the model | `TGOnDeviceInferenceProviderService`, 123 MB and 80 MB resident in two instances |

Input and reply share the window. At this section's 1.12 tokens per word, a rewrite whose reply is as long as its input tops out near 1,700 words.

The model also made a mistake worth keeping. Asked only to fix grammar in "Margin is a menu bar notebook", it wrote "Margin is a notebook menu bar". So on-device output needs the same review as Claude's.

`tokenCount(for:)` and `contextSize` need macOS 26.4 and Margin targets 26.0, so the app needs an `#available` check and a fallback estimate. These numbers come from a small command line probe. M25.12 measures Margin itself.
