# Margin documentation

[Website and interactive sample](https://marginformac.com/) · [GitHub](https://github.com/tayler-id/margin-app) · [Download for Mac](https://github.com/tayler-id/margin-releases/releases/latest)

[Install Margin](https://docs.marginformac.com/#/install) and write your first note. The [searchable guide](https://docs.marginformac.com/) covers the current Mac download. Choose **Help > Margin Help** to read the copy bundled with your app.

## Using Margin

| I want to… | Start here |
| --- | --- |
| Open an existing notebook | [Choose a folder](https://docs.marginformac.com/#/notes-folder) · [Import documents](https://docs.marginformac.com/#/import) · [Restore an earlier version](https://docs.marginformac.com/#/safety) |
| Get around with the keyboard | [Window tour](https://docs.marginformac.com/#/window-tour) · [Shortcuts](https://docs.marginformac.com/#/keyboard-shortcuts) · [Settings](https://docs.marginformac.com/#/settings) |
| Find something I wrote | [Search filters](https://docs.marginformac.com/#/find-and-create) · [Links](https://docs.marginformac.com/#/links) · [Find and replace](https://docs.marginformac.com/#/find-and-replace) |
| Write without Markdown punctuation | [Edit Without Marks](https://docs.marginformac.com/#/edit-without-marks) · [Focus Mode](https://docs.marginformac.com/#/appearance) · [Tables](https://docs.marginformac.com/#/tables) |
| Track a project | [Tasks](https://docs.marginformac.com/#/tasks) · [Properties and boards](https://docs.marginformac.com/#/properties-and-bases) · [Templates](https://docs.marginformac.com/#/slash-menu) |
| Share a note | [Preview](https://docs.marginformac.com/#/preview) · [Check accessibility](https://docs.marginformac.com/#/checks) · [Export and print](https://docs.marginformac.com/#/export) |
| Work with numbers or SQL | [Calculations](https://docs.marginformac.com/#/calc) · [Schema diagrams](https://docs.marginformac.com/#/schema-blocks) · [Review SQL](https://docs.marginformac.com/#/schema-review) · [Databases](https://docs.marginformac.com/#/databases) |
| Control what leaves my Mac | [Privacy](https://docs.marginformac.com/#/privacy) · [AI settings](https://docs.marginformac.com/#/ai) · [Coding agents](https://docs.marginformac.com/#/agents) · [Plugins](https://docs.marginformac.com/#/plugins) |
| Resolve a problem | [Troubleshooting](https://docs.marginformac.com/#/troubleshooting) · [Release notes](https://docs.marginformac.com/#/whats-new) |
| Protect a notebook | [Encrypted notes](https://docs.marginformac.com/#/encrypted-notes) · [Snapshots and backups](https://docs.marginformac.com/#/safety) |
| Record or transcribe | [Audio and scanned documents](https://docs.marginformac.com/#/images) · [Meeting notes](https://docs.marginformac.com/#/ai/write-meeting-notes-from-a-transcript) |
| Run code | [Code blocks](https://docs.marginformac.com/#/code-blocks) · [HTML blocks](https://docs.marginformac.com/#/html-blocks) · [SSH connections](https://docs.marginformac.com/#/databases/connect-through-an-ssh-host) |

## Reference for this source tree

The [Help source](../help/pages) follows the code in this checkout. Use the [build guide](../CONTRIBUTING.md#work-on-help) to preview it locally.

The [website demo](https://marginformac.com/#demo) runs the editor's SQL and Emmet expansion code in the browser. It displays the generated text without running it. After changing either expander, run `make site-expand` to rebuild `docs/site/expand.js` and `docs/site/licenses.txt` and test the public examples.

- [Markdown flavors](flavors.md) lists supported extensions and how conflicting syntax resolves.
- [Calculations](calc.md) pairs example lines with their answers.
- [Bases](bases.md) describes saved searches, tables and boards.
- [Schema abbreviations](schema-abbreviations.md) pairs short forms with expanded SQL.
- [Schema review rules](schema-rules.md) lists what each check looks for.
- [Technical specification](SPEC.md) covers the data model, native bridge, file safety and performance budgets. Some sections describe planned work.

To change a generated reference, edit its source and use `make flavors-doc`, `make calc-doc`, `make bases-doc` or `make schema-doc`.
