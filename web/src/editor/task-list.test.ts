import { expect, test } from "vitest";
import { taskCount, taskRows } from "./task-list";

const notes = [
  { id: "Work/Week.md", title: "Week", folder: "Work", tasks: [{ line: 2, text: "Send the café notes" }, { line: 5, text: "Book the hall", heading: "Friday" }] },
  { id: "Plan.md", title: "Plan", folder: "", tasks: [{ line: 5, text: "Call the pier office", heading: "This week" }] },
];

test("each task is a row under its note's folder and name, with its heading below", () => {
  expect(taskRows(notes)).toEqual([
    { id: "Work/Week.md", line: 2, text: "Send the café notes", source: "Send the café notes", fields: { words: "Send the café notes" }, group: "Work/Week" },
    { id: "Work/Week.md", line: 5, text: "Book the hall", source: "Book the hall", fields: { words: "Book the hall" }, group: "Work/Week", detail: "Friday" },
    { id: "Plan.md", line: 5, text: "Call the pier office", source: "Call the pier office", fields: { words: "Call the pier office" }, group: "Plan", detail: "This week" },
  ]);
});

test("the count names tasks and notes, singular for one, then the older notes left unread, and nothing for none", () => {
  const rows = taskRows(notes);
  expect(taskCount(rows, 0)).toBe("3 open tasks in 2 notes");
  expect(taskCount(rows.slice(2), 0)).toBe("1 open task in 1 note");
  expect(taskCount(rows, 4788)).toBe("3 open tasks in 2 notes, and more in 4,788 older notes");
  expect(taskCount(rows.slice(2), 1)).toBe("1 open task in 1 note, and more in 1 older note");
  expect(taskCount([], 0)).toBe("");
});
