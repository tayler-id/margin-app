# An on-screen test of an agent's proposal, parked

`AgentUITests.swift` is an XCUITest for two lines that wait in `docs/FEATURES.md`: an agent's edit arrives as a proposal the user accepts in the real panel, and the Agents pane lists what the agent read and proposed. It is here and not in `AppUITests/` because its last step has not passed, and a failing test there would fail `make e2e`.

## What it does

It launches Margin with `-MarginAgentSocket`, turns Agents off and on in Settings, and runs the built app's own helper, `Margin.app/Contents/Helpers/margin`, from the test runner: `read Plan.md`, then `propose Plan.md --find May --replace June --why "The date moved."`. Then it opens the review in the panel, clicks Accept All and Apply, and reads the file.

## What ran on 2026-11-12, with the owner away

Seven runs, each of this one test. By the seventh, these steps passed in the real app:

- With the switch off the helper exits 1 and prints "margin: Margin is not listening. Turn on Agents in Margin's Settings."
- With it on, `read` prints the note and `propose` prints "Proposed. The user reviews it in Margin, and nothing changes until they accept it." The file is unchanged.
- The Agents pane lists two rows, "proposed an edit to Plan.md" over "read Plan.md". A row's words are not in its accessibility label, so the test reads its value and its title too.
- The panel shows "Review 1 proposal", and the review shows "margin-cli: The date moved." and the change, with the flag "! Name changed". That flag is the caution M25 puts on a change to a name. It holds nothing back, and a change that had gone stale would say "Text changed".

The last step did not pass. After Accept All and Apply the file still held "Ship in May." two seconds later, and the review looked as it had before the clicks.

## The prompt

The shots kept from the seventh run show a macOS question over the panel, cut off at the panel's edge: "...al" would like to access data from other apps, with Don't Allow and Allow. The session ran in Terminal, so the name is very likely Terminal. The window belongs to UserNotificationCenter and was still on screen when the run ended. Nothing clicked it. `tools/security-prompt.swift` did not know that owner then, so the run was not stopped. It knows it now.

Two things were new in this test, and either may have raised the question: Margin made its socket inside the test runner's container, since the runner's temp folder is `~/Library/Containers/<runner>/Data/tmp/`, and the runner started the helper as a child process. Every other on-screen test also keeps its notes in that container and none had raised it.

While macOS waits for an answer, the access that raised the question is held. If that was Margin's write of the note, Apply would look dead exactly as it did. That is a guess. Nothing here shows a fault in Margin, and nothing rules one out.

## To finish it

1. The owner answers the prompt. If the on-screen tests fail after Don't Allow, that answer is why, since they keep their notes in the runner's container.
2. Put the socket outside any app's container, such as `/tmp/margin-<4 characters>.sock`, and run the test alone with `make e2e ONLY=...` after moving the file back to `AppUITests/`.
3. If Apply still writes nothing, look at what `aiAcrossApply` answers in the real app for a proposal whose note is open in the editor.
4. Run `make e2e-shots NAME=agent`, look at each shot before keeping it since an element's shot crops the screen, and keep `settings-agents-log.png` and `agent-proposal-review.png` in `docs/evidence/shots/`.
