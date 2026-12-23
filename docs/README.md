# Margin documentation

[Website and interactive sample](https://tayler-id.github.io/margin-app/) · [GitHub](https://github.com/tayler-id/margin-app) · [Download for Mac](https://github.com/tayler-id/margin-releases/releases/latest)

[Install Margin](https://tayler-id.github.io/margin-releases/#/install) and write your first note. The [searchable guide](https://tayler-id.github.io/margin-releases/) covers the current Mac download. Choose **Help > Margin Help** to read the copy bundled with your app.

## Using Margin

| I want to… | Start here |
| --- | --- |
| Open an existing notebook | [Choose a folder](https://tayler-id.github.io/margin-releases/#/notes-folder) · [Import documents](https://tayler-id.github.io/margin-releases/#/import) · [Restore an earlier version](https://tayler-id.github.io/margin-releases/#/safety) |
| Get around with the keyboard | [Window tour](https://tayler-id.github.io/margin-releases/#/window-tour) · [Shortcuts](https://tayler-id.github.io/margin-releases/#/keyboard-shortcuts) · [Settings](https://tayler-id.github.io/margin-releases/#/settings) |
| Find something I wrote | [Search filters](https://tayler-id.github.io/margin-releases/#/find-and-create) · [Links](https://tayler-id.github.io/margin-releases/#/links) · [Find and replace](https://tayler-id.github.io/margin-releases/#/find-and-replace) |
| Write without Markdown punctuation | [Edit Without Marks](https://tayler-id.github.io/margin-releases/#/edit-without-marks) · [Focus Mode](https://tayler-id.github.io/margin-releases/#/appearance) · [Tables](https://tayler-id.github.io/margin-releases/#/tables) |
| Track a project | [Tasks](https://tayler-id.github.io/margin-releases/#/tasks) · [Properties and boards](https://tayler-id.github.io/margin-releases/#/properties-and-bases) · [Templates](https://tayler-id.github.io/margin-releases/#/slash-menu) |
| Share a note | [Preview](https://tayler-id.github.io/margin-releases/#/preview) · [Check accessibility](https://tayler-id.github.io/margin-releases/#/checks) · [Export and print](https://tayler-id.github.io/margin-releases/#/export) |
| Work with numbers or SQL | [Calculations](https://tayler-id.github.io/margin-releases/#/calc) · [Schema diagrams](https://tayler-id.github.io/margin-releases/#/schema-blocks) · [Review SQL](https://tayler-id.github.io/margin-releases/#/schema-review) · [Databases](https://tayler-id.github.io/margin-releases/#/databases) |
| Control what leaves my Mac | [Privacy](https://tayler-id.github.io/margin-releases/#/privacy) · [AI settings](https://tayler-id.github.io/margin-releases/#/ai) · [Coding agents](https://tayler-id.github.io/margin-releases/#/agents) · [Plugins](https://tayler-id.github.io/margin-releases/#/plugins) |
| Resolve a problem | [Troubleshooting](https://tayler-id.github.io/margin-releases/#/troubleshooting) · [Release notes](https://tayler-id.github.io/margin-releases/#/whats-new) |
| Protect a notebook | [Encrypted notes](https://tayler-id.github.io/margin-releases/#/encrypted-notes) · [Snapshots and backups](https://tayler-id.github.io/margin-releases/#/safety) |
| Record or transcribe | [Audio and scanned documents](https://tayler-id.github.io/margin-releases/#/images) · [Meeting notes](https://tayler-id.github.io/margin-releases/#/ai/write-meeting-notes-from-a-transcript) |
| Run code | [Code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks) · [HTML blocks](https://tayler-id.github.io/margin-releases/#/html-blocks) · [SSH connections](https://tayler-id.github.io/margin-releases/#/databases/connect-through-an-ssh-host) |

## Reference for this source tree

The [Help source](../help/pages) follows the code in this checkout. Use the [build guide](../CONTRIBUTING.md#work-on-help) to preview it locally.

The [website demo](https://tayler-id.github.io/margin-app/#demo) runs the editor's SQL and Emmet expansion code in the browser. It displays the generated text without running it. After changing either expander, run `make site-expand` to rebuild `docs/site/expand.js` and `docs/site/licenses.txt` and test the public examples.

- [Markdown flavors](flavors.md) lists supported extensions and how conflicting syntax resolves.
- [Calculations](calc.md) pairs example lines with their answers.
- [Bases](bases.md) describes saved searches, tables and boards.
- [Schema abbreviations](schema-abbreviations.md) pairs short forms with expanded SQL.
- [Schema review rules](schema-rules.md) lists what each check looks for.
- [Technical specification](SPEC.md) covers the data model, native bridge, file safety and performance budgets. Some sections describe planned work.

To change a generated reference, edit its source and use `make flavors-doc`, `make calc-doc`, `make bases-doc` or `make schema-doc`.
