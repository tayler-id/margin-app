---
title: Privacy and network use
section: Reference
order: 3
summary: See when Margin reaches the network, what it sends, and where it keeps its files on your Mac.
---

# Privacy and network use

Margin works offline. Your notes stay in your [notes folder](notes-folder.md), and Margin has no account and no server of its own. Remote images and daily update checks are on by default. You can turn both off in [Settings](settings.md).

## When Margin goes online

| What | When | Where it connects |
| --- | --- | --- |
| Claude | You choose Claude in the AI settings, add your key and send a run | Anthropic's API |
| OpenAI | You choose OpenAI in the AI settings, add your key and send a run. With a key, Settings asks OpenAI which models it offers | OpenAI's API |
| Gemini | You choose Gemini in the AI settings, add your key and send a run. With a key, Settings asks Google which models it offers | Google's Gemini API |
| Local | You choose Local in the AI settings and send a run | Ollama or LM Studio on your own Mac, at `localhost`. Nothing leaves your Mac |
| OpenRouter | You choose OpenRouter in the AI settings, add your key and send a run. With a key, Settings asks OpenRouter which models it offers. Margin sends none of OpenRouter's optional headers that name an app | OpenRouter's API, which passes the run to the model's provider |
| [Database connections](databases.md) | You add a connection and run a command against it | The database server you named, through the SSH host you named for it when it has one |
| [Remote images](images.md#show-images-from-the-web) | Load remote images is on, which it is at first, and a note shows an image from a web address | That image's address |
| Updates | Check for updates once a day is on, which it is at first, in Margin 0.1.6 and later. It asks for a short list of versions and nothing about you or your notes. | The list beside this guide, and GitHub for the download when you install one |
| Links you open | You click or ⌘-click a web link | Your default browser opens it |

Everything else stays on your Mac:

- Margin bundles its [currency rates](calc.md#convert-currencies) and never fetches rates while it runs.
- Margin 0.1.5 and earlier never check for updates. Homebrew does that when you run `brew upgrade`.
- Note Health does not test web links.
- AI on this Mac, and [Find by meaning](ai-across-notes.md#search-by-meaning), run on your Mac.
- [Coding agents](agents.md) connect through a file on your Mac that exists only while Agents is on. Margin opens no network port.
- [Plugins](plugins.md#what-a-plugin-cannot-do) run with no network access, and export templates and themes cannot load web fonts or style sheets.

## What Claude receives

With Claude on, a run sends the text it works on, `.margin/ai.md` if your folder has one, and any notes the command reads, such as a checklist for Check Against…. Before sending more than a selection, Margin shows the scope, the word count and an estimated cost, and waits for you to click Send.

Margin never sends:

- A note kept out of AI by `.margin/ai.json` or `ai: false`.
- A passage between `<!-- margin:protect -->` and `<!-- /margin:protect -->`. It goes as a placeholder.
- An [encrypted note](encrypted-notes.md). AI commands and Chat refuse it, and coding agents cannot read it.

The AI log records the time, provider, model, scope, tokens and cost of each run, never the text. See [AI in a note](ai.md).

## Code and scripts in notes

Margin strips scripts from ordinary Markdown and HTML in the preview. A fenced [`{=html}` block](html-blocks.md) can run its own scripts in an isolated frame without network access. A [runnable code block](code-blocks.md#run-a-code-block) runs on your Mac only when you ask it to. Read the code before you run it.

## Where Margin keeps its files

Besides your notes, their attachments and the `.margin` folder, Margin keeps its own files in `~/Library/Application Support/Margin/`:

| File or folder | What it holds |
| --- | --- |
| `Snapshots/` | [Earlier versions of each note](safety.md#snapshots), for 7 days |
| `Backups/` | Hourly backups of your notes folder |
| `pins.json` | Pinned notes |
| `layouts.json` | Saved layouts |
| `keybindings.json` | Your custom shortcuts |
| `connections.json` | Database connections, without passwords |
| `ai-log.jsonl` | The AI log |
| `Semantic/` | What Find by meaning learned about each section |
| `agent.sock` | The connection for coding agents, only while Agents is on |

Passwords for database connections, the keys for your AI providers, and the key for [encrypted notes](encrypted-notes.md) live in the macOS Keychain.

To remove everything Margin keeps outside your notes, see [Install Margin](install.md#uninstall-margin).

## See also

- [AI in a note](ai.md), to turn AI on and keep notes and passages out of it
- [Connect a coding agent](agents.md), for what agents can and cannot see
- [How Margin keeps your notes safe](safety.md), for snapshots and backups
