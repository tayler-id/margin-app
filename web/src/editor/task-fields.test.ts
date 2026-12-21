import { expect, test } from "vitest";
import { fieldSummary, isOverdue, taskFields, taskMatches } from "./task-fields";

// M24.50: a task's due date, priority and owner, in the Obsidian Tasks plugin's emoji and Dataview forms.

test("the emoji form gives the due date and the priority, and the words lose them", () => {
  expect(taskFields("Send the budget 📅 2026-11-20 ⏫")).toEqual({ words: "Send the budget", due: "2026-11-20", priority: "high" });
  expect(taskFields("Fix the leak 🔺")).toEqual({ words: "Fix the leak", priority: "highest" });
  expect(taskFields("Tidy 🔼 up")).toEqual({ words: "Tidy up", priority: "medium" });
  expect(taskFields("Sweep 🔽")).toEqual({ words: "Sweep", priority: "low" });
  expect(taskFields("Someday ⏬️")).toEqual({ words: "Someday", priority: "lowest" });
});

test("the Dataview form gives the due date, the priority and the owner, in square or round brackets", () => {
  expect(taskFields("Book the room [due:: 2026-11-18] [priority:: low] [owner:: Bo]")).toEqual({ words: "Book the room", due: "2026-11-18", priority: "low", owner: "Bo" });
  expect(taskFields("Call (owner:: Ada Lovelace) (due:: 2026-12-01)")).toEqual({ words: "Call", due: "2026-12-01", owner: "Ada Lovelace" });
});

test("a date that is no day of the calendar is no due date, and plain words have no fields", () => {
  expect(taskFields("Pay 📅 2026-02-30")).toEqual({ words: "Pay 📅 2026-02-30" });
  expect(taskFields("Just words")).toEqual({ words: "Just words" });
});

test("a task is overdue when its due date is before today, and not on the day", () => {
  expect(isOverdue({ words: "a", due: "2026-11-13" }, "2026-11-14")).toBe(true);
  expect(isOverdue({ words: "a", due: "2026-11-14" }, "2026-11-14")).toBe(false);
  expect(isOverdue({ words: "a" }, "2026-11-14")).toBe(false);
});

test("the line under a task names its heading, due date, priority and owner", () => {
  expect(fieldSummary({ words: "a", due: "2026-11-20", priority: "high", owner: "Ada" }, "Friday")).toBe("Friday · due 2026-11-20 · high priority · Ada");
  expect(fieldSummary({ words: "a" }, "Friday")).toBe("Friday");
  expect(fieldSummary({ words: "a", owner: "Bo" })).toBe("Bo");
});

test("the filter's overdue and owner: words pick tasks by their fields, and other words are left to the text", () => {
  const ada = { words: "Send", due: "2026-11-01", owner: "Ada Lovelace" };
  const bo = { words: "Book", due: "2026-12-01", owner: "Bo" };
  expect([taskMatches(ada, "overdue", "2026-11-14"), taskMatches(bo, " Overdue ", "2026-11-14")]).toEqual([true, false]);
  expect([taskMatches(ada, "owner:ada", "2026-11-14"), taskMatches(bo, "owner:ada", "2026-11-14"), taskMatches({ words: "x" }, "owner:ada", "2026-11-14")]).toEqual([true, false, false]);
  expect(taskMatches(ada, "send", "2026-11-14")).toBeUndefined();
});
