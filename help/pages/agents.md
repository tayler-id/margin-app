---
title: Connect a coding agent
section: Coding agents
order: 1
summary: Let Claude Code, Codex or another MCP agent search and read your notes and propose edits that you review.
---

# Connect a coding agent

Margin can serve your notes to a coding agent such as Claude Code or Codex, over the Model Context Protocol (MCP) or a command line. The agent can search and read your notes. Every edit it makes arrives as a proposal, and nothing reaches a file until you accept it. The connection stays on your Mac, and Margin [opens no network port](privacy.md#when-margin-goes-online).

## Turn on Agents

1. Press ⌘, and open the [Agents pane](settings.md#agents).
2. Turn on the switch.

Agents is off until you turn it on. While it is off, an agent's requests get an answer that says so.

The switch is not a security boundary. Your notes are plain files, and an agent can read them from disk with no connection at all. What the connection adds is search, structure and edits you review.

## Connect Claude Code, Codex or another MCP client

1. In the Agents pane, click the copy button for your agent: Claude Code, Codex, or any MCP client.
2. Paste the setup where your agent's documentation says to add an MCP server.

The setup starts the `margin` command, which [Homebrew put on your PATH](install.md#install-with-homebrew), as `margin mcp`. If Margin is not running when the agent starts, the command starts it in the background.

## What an agent can do

An agent has six tools, the same over MCP and the command line. The first four only read, so most agents run them without asking you.

| Tool | What it does |
| --- | --- |
| `search_notes` | Searches your notes and returns each match's path, title and snippet, up to 50 notes |
| `list_notes` | Lists every note's path and title, in one folder or all of them |
| `read_note` | Returns a note's text |
| `outline` | Returns a note's headings |
| `propose_edit` | Proposes replacing one piece of text in a note, with a reason |
| `propose_note` | Proposes a new note with a title, text, a reason and an optional folder |

A `propose_edit` must name text that appears exactly once in the note. Otherwise the answer is `stale`, and the agent reads the note again.

## Use the margin command

For an agent without MCP, each `margin` command makes one tool call and prints JSON:

```sh
margin search <words>
margin list [folder]
margin read <path>
margin outline <path>
margin propose <path> --find <text> --replace <text> --why <text>
margin propose --new --title <text> --why <text> [--folder <folder>] < text
```

A failure prints `margin: <reason>` and exits with status 1. A message can be up to 8 MB each way, so a longer note fails with that reason.

## Review what an agent proposes

When proposals wait, a button in the editor's [footer](window-tour.md#the-footer) says how many. Click it, or press ⌘J and choose Review Agent Proposals.

Proposals open in the same review as [Change Across Notes](ai-across-notes.md#change-several-notes-at-once). Accept or reject each hunk or each note. Click Cancel to keep them for later, or Reject All to drop them.

- A second edit from the same agent to the same note builds on its first, so you review each note once.
- A proposed new note never lands on a path that already exists.
- Margin holds up to 50 proposals and 64 MB. [Switching to another notes folder](notes-folder.md#change-the-folder) drops them.

## See what agents did

The Agents pane shows the last five events, so you can see what each agent read and proposed. Margin keeps these in memory only, and forgets them when it quits.

## What agents cannot see

- A note kept out of AI, by `.margin/ai.json` or `ai: false`, never appears to an agent, in search results or by path. It answers as a missing note does.
- A passage between `<!-- margin:protect -->` marks comes back as `(protected)`, and search matches only text an agent may see.
- Margin refuses a path outside the notes folder, and a link that leads out of it.

See [AI in a note](ai.md#set-rules-for-a-folder) to keep notes out.

## Check agent instruction files

Agents such as Claude Code, Cursor and Copilot read instruction files from your project, and most pass over a setting they do not know without a word. Check Agent Files finds those mistakes.

1. Press ⇧⌘P and choose Check Agent Files.
2. Margin lists each instruction file in your notes folder with its problems, or No problems.
3. Choose a row and press Return to open the file, or show it in Finder.

Margin checks `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` and `GEMINI.md` in any folder, Claude Code's rules, skills and subagents under `.claude/`, Cursor rules under `.cursor/rules/`, and Copilot's instruction files under `.github/`. It flags misspelled or unknown front matter keys, values an agent does not accept, and files past the length an agent's docs advise, such as a `CLAUDE.md` over 200 lines or an `AGENTS.md` over 32 KiB. For a rule that applies to some files, the row says where, such as "Cursor rule · Applies to src/**/*.ts".

## See what an agent loads with a file

1. Open a `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` or `GEMINI.md`.
2. Press ⇧⌘P and choose Agent Context.

The list shows the files an agent loads with this one, under Loaded with it, and the files it imports with `@path`, as a tree under Imports. A row marks an import that is missing, outside the notes folder, already imported above, or past the number of hops the agent follows. The last line counts the files and lines the agent reads. Press Return to open a file.

## See also

- [AI in a note](ai.md), to keep notes and passages away from agents and AI
- [AI across notes](ai-across-notes.md), for the review where agent proposals wait
- [Troubleshooting](troubleshooting.md), when an agent cannot reach Margin
