---
title: Open tasks across notes
section: Organize
order: 2
summary: List every unchecked task in your notes, filter by owner or by what is overdue, and jump to its line.
---

# Open tasks across notes

Open Tasks gathers every [unchecked task](lists-and-tasks.md#check-off-a-task) from every note into one list, so you can see what is left to do without opening each note. Each row leads back to the line the task came from.

## List your open tasks

Press ⇧⌘P and choose Open Tasks…. The list shows each `- [ ]` task that has words, under its note's folder and name, with the heading it sits under. Tasks in [front matter](properties-and-bases.md#edit-a-notes-properties) and [code blocks](code-blocks.md) are left out.

A line under the list counts what it shows, such as "12 open tasks in 4 notes". Margin reads the newest notes first and stops after 500 tasks. When it stops early, the line adds how many older notes it left, such as "and more in 4,788 older notes".

## Go to a task

Choose a task and press Return, or click it. Margin opens the note with the caret at the start of the task's words. If the task moved since the list was made, Margin finds it by its words. If it is no longer open, Margin opens the note at the top and says, for example, "That task is no longer open in Plan."

## Add due dates, priorities and owners

Margin reads the task format of the Obsidian Tasks plugin, and the Dataview form of the same fields.

| Field | Write | Or write |
| --- | --- | --- |
| Due date | `📅 2026-11-20` | `[due:: 2026-11-20]` |
| Priority | 🔺 highest, ⏫ high, 🔼 medium, 🔽 low, ⏬ lowest | `[priority:: high]` |
| Owner | | `[owner:: Ada]` |

For example:

```markdown
- [ ] Send the budget [due:: 2026-11-20] [priority:: high] [owner:: Ada]
```

Each row shows the task's words without the fields, and under them its heading, its due date, its priority and its owner. A date that is not a real day, such as 2026-02-30, stays part of the words.

## Filter tasks

Type in the list's filter:

| Type | To see |
| --- | --- |
| Any words | Tasks whose words hold them |
| `overdue` | Tasks due before today |
| `owner:ada` | Tasks whose owner starts with ada, in any case |

## Pull tasks out of a meeting note

With AI on, Pull Action Items reads a meeting note and proposes a task list of what people agreed to do, with owners and due dates. See [AI in a note](ai.md#pull-action-items).

## See also

- [Lists and tasks](lists-and-tasks.md), to write tasks and check them off
- [Find and create notes](find-and-create.md), to find notes with open tasks through `kind:todo`
- [Tags, properties and bases](properties-and-bases.md), to track notes on a board by a property
- [AI in a note](ai.md), to pull action items out of a meeting note
