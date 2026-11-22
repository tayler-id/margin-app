---
title: AI in a note
section: AI
order: 1
summary: Turn on AI on this Mac or with Claude, rewrite and reshape text as proposals you review, and see what leaves your Mac.
---

# AI in a note

AI is off until you turn it on. When it is on, AI commands rewrite, shorten, translate and reshape your text, but never change a note by themselves. Every reply arrives as a proposal under the text it would change, and you accept or reject each part.

## Turn on AI

1. Press ⌘, and open the [AI settings](settings.md#ai).
2. Choose one:
   - Off. No AI command shows and no AI code runs.
   - On this Mac. Margin uses Apple's on-device model. You need no account, and [nothing leaves your Mac](privacy.md#when-margin-goes-online).
   - Claude. Margin sends text to Anthropic's Claude with your own API key. Enter the key when you choose Claude.
   - OpenAI. Margin sends text to OpenAI with your own API key, in Margin 0.1.10 and later. Enter the key when you choose OpenAI, then pick a model. GPT-6.2 Astra is the first choice, as OpenAI advises.
   - Gemini. Margin sends text to Google's Gemini with your own API key from Google AI Studio, in Margin 0.1.10 and later. Gemini 4 Hydrogen is the first choice, as Google advises.
   - OpenRouter. Margin sends text to OpenRouter with your own API key, in Margin 0.1.10 and later, and OpenRouter passes it to the model you pick, from Anthropic, OpenAI, Google and others. Claude Sonnet 5.5 is the first choice. OpenRouter's cost depends on which provider serves a run, so Margin's estimate takes the highest price it lists, with OpenRouter's 5.5% fee on credits.
   - Local. Margin sends text to a model server on your Mac, Ollama or LM Studio, in Margin 0.1.10 and later. Choose the server, change its port if you moved it, and pick one of the models it lists. It needs no key, costs nothing, and nothing leaves your Mac. Like the on-device model, it reads short passages, since Ollama reads 4,096 tokens unless you set it to read more.

Margin keeps each key in the macOS Keychain, under its provider's name, and nowhere else. The Send bar names the provider and shows what a run should cost at its prices, with the date Margin read them.

The on-device model reads about 4,096 tokens at a time, reply included, so it works on passages. Margin splits a long section at its headings, then at its paragraphs. Claude reads whole notes.

## Run an AI command

1. Select text, or put the caret in a section.
2. Press ⌘J, click the AI button in the [format bar](formatting.md#use-the-format-bar), or choose the AI row in the slash menu.
3. Choose a command. If it needs a detail, such as a tone or a language, it asks first.

A command reads the selection if there is one, otherwise the caret's section, otherwise the whole note. A read-only note offers no AI commands.

| Command | What it does |
| --- | --- |
| Rewrite | Rewrites the text |
| Shorten | Makes it shorter |
| Expand | Makes it longer |
| Fix Grammar | Fixes the grammar |
| Change Tone… | Rewrites it in a tone you name |
| Change Reading Level… | Rewrites it for a reading level you name |
| Translate… | Translates it and keeps the formatting |
| Write Outline | Writes an outline below the text |
| Summarize | Writes a summary below the text |
| Notes to Draft | Turns rough notes into prose |
| Suggest Headings | Proposes headings for the text |
| Suggest Title | Proposes a title for the note |
| Prose to Table | Turns the text into a table |
| Prose to Checklist | Turns the text into a task list |
| Prose to Diagram | Writes a Mermaid diagram below the text |
| Pull Action Items | Lists a meeting's action items |
| Draft from Template… | Pours the text into a template |
| Explain | Explains the code block or equation at the caret |
| Write Tests for Block | Proposes tests for the code block at the caret, in a test block below it. See [Run a code block](code-blocks.md#write-tests-for-a-block) |

For commands that work across several notes, such as Ask About Notes and Review Draft, see [AI across notes](ai-across-notes.md).

## Chat about a note

1. Press ⌘J and choose Ask in Chat. A pane opens to the right of the note.
2. Type a question and press Return. Shift-Return starts a new line.
3. The answer streams in under your question. Ask the next one in the same field, and the earlier turns go along with it.

Above the field, Goes along lists what each question takes, the open note first, with its word count. To add another note or a folder, type @ and the start of its name, then press Return or Tab, or click it. Arrow keys move through the choices and Esc closes them. A folder sends each note in it. A note kept out of AI stays on the list with the reason and sends nothing, and a folder's row says how many of its notes stay out. Remove takes a row off, the open note too, until you open another note or start a new chat.

To ask across the whole notes folder, type @ and choose All notes, the first choice, in Margin 0.1.10 and later. Each question then searches your notes on this Mac, by their words and, with Find by meaning on, by meaning too, and lists under Goes along the passages it would send, one section of a note at most. Remove takes a passage off, and the line above Send counts the passages and words that go. On this Mac the passages fill one window of about 1,100 words, and with Claude or another hosted model about 6,000. A question that follows another searches with the two questions before it, so "When was it built?" still finds the pier you asked about. Margin reads each passage again from your notes when you press Send, so a note you keep out of AI after the list showed it sends nothing. When the passages leave room, notes your best passages link to, or that link to them, fill it. A question that starts "How many" also gets a count from Margin's index of the notes AI may read, such as how many notes tagged recipes have status tested, listed as Count from the index, which Remove takes off like a passage.

With Claude, another hosted model, or a model server on this Mac whose model takes tools chosen, All notes also lets the model search and read your notes itself while it answers, with four tools that only read: one searches the notes, one reads a section, one lists a note's links, and one finds notes by a property such as `status: tested`. Each reads only notes AI may read, and a note kept out of AI reads as if it were not there. A question takes at most 5 rounds of reads and 8,000 words of notes unless the folder's `.margin/ai.json` says otherwise, such as `{"reads": {"rounds": 3, "words": 4000}}`, and the line above Send counts those words in its estimate before anything goes. Each read shows in the chat as it runs.

A folder you add with @ goes whole when it fits what the model reads at once, about 1,100 words on this Mac and 6,000 with Claude or a hosted model. A bigger folder says so on its row, and each question searches inside it for that many words instead. When an answer says "The notes given do not say.", a Search Harder button under it asks the same question again across all notes, without the notes that answer already had, and with a model that takes tools it may also read the notes itself.

A PDF a note links to, as `[report](Report.pdf)` or `![[Report.pdf]]`, is searched with that note, page by page, with up to its first 50 pages read and a scanned page read with Vision on this Mac. A passage from it is headed by the file and the page, such as Report.pdf, page 2, and cites the note that links it. Only PDFs inside the notes folder count, and a PDF that only notes kept out of AI link stays out.

The open note goes along with each question, as it is when you ask, with [protected passages](#keep-a-passage-away-from-ai) sent as placeholders. A note kept out of AI sends nothing, and the pane says why. On this Mac, a question takes only the newest earlier turns that fit the on-device model beside the note, and a line under the answer says how many it left out. Claude gets every earlier turn. With Claude, each question waits under a line that names what goes, counts its words and estimates the cost, as for any [AI command](#see-what-a-run-will-send). Click Send or press ⌘↩ to send it, or Cancel to keep it.

An answer names the notes it drew on, each as a link with a short quote. Click a link to open its note. When a note does not hold the quote, or the note did not go along with that question, Not found in note follows it, so check that claim yourself.

When an answer suggests a change to the open note, it shows as a Suggested change, the old text struck through above the new. Click Apply to put it in the note as a proposal, where you [review it](#review-a-proposal) as you would any AI command's. If the note no longer holds the old text, the pane says so and nothing changes.

- **Web Search**, with Claude chosen, in Margin 0.1.10 and later, lets Claude search the web for that chat's questions, at most five times a question. It is off until you click it. Each search shows what Claude searched for and the pages it read, and an answer lists the pages it cites under Sources. Click a page to open it in your browser. The line before Send counts up to five searches at Anthropic's price of $10 per 1,000, so it adds $0.05. Your question goes to Anthropic, which runs the searches. Margin itself reaches no other site.
- **Tools**, with Claude chosen, in Margin 0.1.10 and later. Add an MCP server in Settings, AI, Tools, by a name and the command that starts it, such as `npx -y @scope/server`. A chat starts each server on this Mac with its first question, lists the tools Claude may call above the chat, and stops the servers when you close the chat or start a new one. A tool that says it only reads runs, and the chat shows what it was asked and what it gave back. Any other tool asks first, showing its arguments, with Allow Once and Deny. Deny tells Claude you refused. What a tool gives back goes to Claude as it is, cut at 20,000 characters, so a tool that reads your notes folder can send Claude a note you keep out of AI. What a tool gives back reaches your note only through an answer you apply as a proposal. After eight rounds of calls in one question, Margin stops the answer and says so.
- **Recent** lists your saved chats, newest first. Choose one to carry on with it.
- **New** starts another chat.
- **Save** writes the chat into your notes folder as a note named for it, each turn under You or Margin. The note you have open stays open.
- **Close** takes the pane away. Esc in the field puts you back in the note and leaves the pane open.
- Drag the pane's left edge to widen it.

Margin saves a chat once an answer is complete, one file a chat in `~/Library/Application Support/Margin/Chats/`. A question whose answer fails is not saved, and the line under the chat says why.

## Review a proposal

The reply streams into a proposal drawn under the text it would change. The note stays as it was until you accept.

- Accept or reject each part, called a hunk, or edit it first.
- Press ⌘↩ to accept every hunk.
- Press Esc to discard the proposal.

Accepting is one step of undo. If you stop a reply, what arrived so far stays as a proposal marked Stopped. If you edit the note over a hunk while the AI works, Margin keeps your edit, and that hunk can no longer be accepted.

## Watch for changed details

Margin checks each hunk, in code and not with the model, for changes to numbers, dates, web addresses, inline code, names, and the words must, shall and required. A hunk that changes one shows a glyph and a word such as "Number changed". Accept All skips it until you accept it on its own.

## Keep a passage away from AI

Wrap a passage in these two comments:

```markdown
<!-- margin:protect -->
The contract value is $48,000.
<!-- /margin:protect -->
```

The passage goes to the model as a placeholder and comes back unchanged. A run that would send only protected text sends nothing and says so. A protect mark with no end runs to the end of the note.

## Reshape text

- Write Outline and Summarize read the selection, or else the whole note, and put their reply a blank line below it.
- Notes to Draft and Suggest Headings replace what they read.
- Suggest Title reads the first 1,000 words and replaces the first heading, or adds one at the top.
- Prose to Table and Prose to Checklist replace what they read. Prose to Diagram puts a [Mermaid block](preview.md#draw-diagrams) below it.

Margin checks that a table, a checklist or a diagram reply has the right shape. A reply that does not says "Did not parse" and stays for you to read.

## Pull action items

Open a meeting note, press ⌘J and choose Pull Action Items. Margin reads the whole note and proposes a [task list](lists-and-tasks.md) under `## Action items` at its end, one task a line, with the owner and due date when the note names them, such as `- [ ] Send the budget (Ada, Friday)`. It leaves out what the note already has as a task. If there is nothing to pull, it says "The note holds no action items."

## Finish a sentence as you type

With On this Mac chosen in Settings, AI, turn on Complete as I type. When you stop typing for a moment at the end of a paragraph of three or more words, the rest of the sentence shows in grey after the caret. Press Tab to take it, and ⌘Z takes it back out. Any other key, a click or moving the caret drops it.

It runs on your Mac with Apple's on-device model, and nothing leaves it. It stays quiet in code blocks, front matter and tables, and in a note with `ai: false` or in a folder `.margin/ai.json` keeps out of AI. It is off until you turn it on.

## Write meeting notes from a transcript

After [Transcribe Audio…](images.md#transcribe-a-recording) writes a meeting's transcript, press ⌘J and choose Meeting Notes from Transcript. Margin reads the selection, or the whole note when nothing is selected, and proposes meeting notes below it under three headings: `## Summary`, a short paragraph; `## Decisions`, a list of what was decided; and `## Action items`, a [task list](lists-and-tasks.md) with the owner and due date when the transcript names them. A heading the meeting gave nothing for says None.

It reads only a transcript with times, such as `[01:15]` at the start of a paragraph. On other text it says so and sends nothing.

## Explain code or an equation

Put the caret in a [code block](code-blocks.md) or an equation, press ⌘J and choose Explain. The explanation appears in a popover. Click Insert to put it below the block.

## Draft from a template

1. Select your rough notes, or select nothing to use the whole note.
2. Press ⌘J and choose Draft from Template….
3. Choose a template from the list above the note.

The reply replaces what it read, as a proposal, in the template's shape. Margin flags any detail from your notes that the draft lost, and any number, date, link or requirement that is in neither your notes nor the template. See [Slash menu, snippets and templates](slash-menu.md#insert-a-template) for templates.

## See what a run will send

A run on this Mac says "Stays on this Mac".

With Claude, Margin asks before it sends more than a selection, or a selection over 1,000 words or of the whole note. One line shows the scope, the word count and an estimated cost, with Send and Cancel. Press ⌘↩ to send. After the run, the proposal shows the tokens used and the estimated cost, with the date of the price table it used.

Replies have no tools. A note that tells the model to ignore its instructions can only change a proposal, which you still review.

## Set rules for a folder

Put these files in your [notes folder's](notes-folder.md#files-margin-keeps-in-the-margin-folder) `.margin` folder:

- `.margin/ai.md` holds the audience, terms and style every run should follow. With Claude, the Send line names it and counts its words.
- `.margin/ai.json` lists folders and notes to keep out of AI, such as `{"exclude": ["Private"]}`, and can name a model for a command. See [Choose a model for a command](#choose-a-model-for-a-command).

To keep one note out, add `ai: false` to its front matter. A note kept out refuses an AI command with the reason, before anything is sent. If Margin cannot read `.margin/ai.json`, or it holds a field Margin does not know, AI pauses for the folder and says why.

## Save your own AI commands

1. In your notes folder, add a Markdown file to `.margin/commands/`.
2. Write a `# Title` line, then the prompt on the lines after it.

The command appears in ⌘J and the palette while AI is on, under its title. It rewrites what it reads, like Rewrite, and Margin reads the file fresh for each run. A file Margin cannot use shows as `Name.md (broken)` and says why when you run it.

To run the command on a model of its own, in Margin 0.1.10 and later, put front matter above the title:

```markdown
---
model: gpt-6.2-sol
---
# Tighten

Make this tighter. Keep every fact.
```

## Choose a model for a command

In Margin 0.1.10 and later, a command can run on a model of its own instead of the one Settings chooses. A saved command names it in its front matter, as above. For a built-in command, add `models` to `.margin/ai.json`, by the command's id:

```json
{"models": {"ai.summarize": "gpt-6-luna", "ai.across": "claude-haiku-5-5"}}
```

The model must be one the chosen provider offers, such as one in its Model menu in Settings, AI. Any other name runs on the provider's own model, so one file can name models for two providers and only the chosen one's count. The Send bar's estimate, the proposal's cost and the AI log use the command's model and its price. The on-device model takes no other model. Ask in Chat and Describe Image use the model Settings chooses.

| Command | Id |
| --- | --- |
| Rewrite | `ai.rewrite` |
| Shorten | `ai.shorten` |
| Expand | `ai.expand` |
| Fix Grammar | `ai.fixGrammar` |
| Change Tone… | `ai.changeTone` |
| Change Reading Level… | `ai.changeReadingLevel` |
| Translate… | `ai.translate` |
| Write Outline | `ai.outline` |
| Summarize | `ai.summarize` |
| Notes to Draft | `ai.notesToDraft` |
| Draft from Template… | `ai.draftFromTemplate` |
| Suggest Headings | `ai.suggestHeadings` |
| Suggest Title | `ai.suggestTitle` |
| Prose to Table | `ai.proseToTable` |
| Prose to Checklist | `ai.proseToChecklist` |
| Pull Action Items | `ai.actionItems` |
| Meeting Notes from Transcript | `ai.meetingNotes` |
| Prose to Diagram | `ai.proseToDiagram` |
| Explain | `ai.explain` |
| Review Draft | `ai.reviewDraft` |
| Check Against… | `ai.checkAgainst` |
| Ask About Notes… | `ai.ask` |
| Change Across Notes… | `ai.across` |
| Fill Property with AI… | `ai.fillProperty` |

## See which text came from AI

Press ⇧⌘P and choose Show Authorship. Margin records the AI text you accept in `.margin/authorship/`, with its source and date, and adds nothing to the note's file.

## Check the AI log

Margin logs each run in `ai-log.jsonl` in its Application Support folder: the time, the provider, the model, the scope, the tokens and the cost. Each chat question writes one row with the scope `chat`, its tokens summed over every round of tool calls, and its cost including any web searches. The log never holds note text.

## See also

- [AI across notes](ai-across-notes.md), to ask questions of every note and change many at once
- [Privacy and network use](privacy.md), for exactly what Claude receives and what stays on your Mac
- [Connect a coding agent](agents.md), to let Claude Code or Codex read your notes and propose edits
- [Review SQL](schema-review.md), where AI can explain a finding and propose a fix
