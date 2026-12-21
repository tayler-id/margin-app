import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M28.6: a base's cells edit in place. A cell writes one key in its note's front matter, as one undo step.
const base = "views:\n  - type: table\n    name: Work\n    order: [file.name, status, priority, done, file.folder]\n";
const note = `---\nstatus: draft\n---\n# Work\n\n\`\`\`base\n${base}\`\`\`\n`;
const plan = "---\nstatus: draft\npriority: 2\ndone: false\n---\nPlan body\n";
const zeta = "---\nstatus: done\n---\nZeta body\n";
const rows = {
  rows: [
    { id: "Work.md", values: { "file.name": { text: "Work" }, status: { text: "draft" } } },
    { id: "Projects/Plan.md", values: { "file.name": { text: "Plan" }, status: { text: "draft" }, priority: { number: 2 }, done: { bool: false }, "file.folder": { text: "Projects" } } },
    { id: "Zeta.md", values: { "file.name": { text: "Zeta" }, status: { text: "done" } } },
  ],
  unreadable: [],
};

interface Replies {
  write?: unknown;
  writeDelay?: number;
}

async function open(page: Page, replies: Replies = {}): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ({ answer, notes, write, writeDelay }: { answer: unknown; notes: Record<string, string>; write: unknown; writeDelay: number }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; id?: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => {
        const recorded = previous(message);
        if (message.type === "evaluateBase") return Promise.resolve(answer);
        if (message.type === "readNote") return Promise.resolve({ text: notes[message.id ?? ""], digest: `digest of ${message.id ?? ""}` });
        if (message.type === "writeNote") return new Promise((resolve) => setTimeout(() => resolve(write), writeDelay));
        if (message.type === "undoNoteWrite") return Promise.resolve({ edit: 7 });
        return recorded;
      };
    },
    { answer: rows, notes: { "Projects/Plan.md": plan, "Zeta.md": zeta }, write: replies.write ?? { edit: 7 }, writeDelay: replies.writeDelay ?? 0 },
  );
  await receive(page, { type: "openDocument", id: "Work.md", epoch: 1, text: note, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await expect(view(page).getByRole("row")).toHaveCount(4);
}

const view = (page: Page) => page.getByRole("region", { name: "Work" }).first();
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: { type: string }[] }).__sent.filter((message) => message.type === wanted), type);
const flushed = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

async function edit(page: Page, label: string, value: string): Promise<void> {
  await view(page).getByRole("button", { name: label }).click();
  const field = view(page).getByLabel(label, { exact: true });
  await field.fill(value);
  await field.press("Enter");
}

test("a cell of another note writes that note through native, and ⌘Z and ⇧⌘Z undo and redo it", async ({ page }) => {
  await open(page);
  await expect(view(page).getByRole("button", { name: "status of Plan" })).toHaveText("draft");
  await edit(page, "status of Plan", "done");
  await expect.poll(() => sent(page, "writeNote")).toEqual([{ type: "writeNote", id: "Projects/Plan.md", digest: "digest of Projects/Plan.md", text: plan.replace("status: draft", "status: done") }]);
  expect(await sent(page, "readNote")).toEqual([{ type: "readNote", id: "Projects/Plan.md" }]);
  await expect.poll(async () => (await sent(page, "evaluateBase")).length, { message: "the table asks again after the write" }).toBe(2);
  await expect(view(page).getByRole("button", { name: "status of Plan" }), "focus comes back to the cell").toBeFocused();
  expect(await flushed(page), "the open note stays as it was").toBeNull();
  await page.keyboard.press("Meta+z");
  await expect.poll(() => sent(page, "undoNoteWrite")).toEqual([{ type: "undoNoteWrite", edit: 7, redo: false }]);
  await expect.poll(async () => (await sent(page, "evaluateBase")).length, { message: "the table asks again after the undo" }).toBe(3);
  await expect(view(page).getByRole("button", { name: "status of Plan" }), "the redraw keeps focus on the cell").toBeFocused();
  await page.keyboard.press("Meta+Shift+z");
  await expect.poll(() => sent(page, "undoNoteWrite")).toEqual([
    { type: "undoNoteWrite", edit: 7, redo: false },
    { type: "undoNoteWrite", edit: 7, redo: true },
  ]);
  expect(await flushed(page)).toBeNull();
});

test("a cell of the open note edits its own front matter, and ⌘Z restores it", async ({ page }) => {
  await open(page);
  await edit(page, "status of Work", "doing");
  expect(await flushed(page)).toBe(note.replace("status: draft", "status: doing"));
  await expect(view(page).getByRole("button", { name: "status of Work" }), "the row shows the editor's text, not the index's").toHaveText("doing");
  expect(await sent(page, "writeNote")).toEqual([]);
  await view(page).getByRole("button", { name: "status of Work" }).focus();
  await page.keyboard.press("Meta+z");
  expect(await flushed(page)).toBe(note);
  await expect(view(page).getByRole("button", { name: "status of Work" })).toHaveText("draft");
});

test("Undo takes the editor's typing and a cell's write in the order they happened", async ({ page }) => {
  await open(page);
  await edit(page, "status of Plan", "done");
  await expect.poll(async () => (await sent(page, "writeNote")).length).toBe(1);
  await page.locator(".cm-line", { hasText: "# Work" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("s");
  await page.keyboard.press("Meta+z");
  expect(await flushed(page)).toBe(note);
  expect(await sent(page, "undoNoteWrite")).toEqual([]);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => sent(page, "undoNoteWrite")).toEqual([{ type: "undoNoteWrite", edit: 7, redo: false }]);
});

test("a yes or no cell is a checkbox that writes on a click", async ({ page }) => {
  await open(page);
  await view(page).getByRole("checkbox", { name: "done of Plan" }).click();
  await expect.poll(() => sent(page, "writeNote")).toEqual([{ type: "writeNote", id: "Projects/Plan.md", digest: "digest of Projects/Plan.md", text: plan.replace("done: false", "done: true") }]);
});

test("a number cell writes a number, and an empty cell reads a number by its shape", async ({ page }) => {
  await open(page);
  // A number field takes .5, which the shape a plain field reads would leave as text.
  await edit(page, "priority of Plan", ".5");
  await expect.poll(async () => (await sent(page, "writeNote")).length).toBe(1);
  await edit(page, "priority of Zeta", "5");
  await expect.poll(async () => (await sent(page, "writeNote")).length).toBe(2);
  const writes = (await sent(page, "writeNote")) as unknown as { text: string }[];
  expect(writes.map((write) => write.text)).toEqual([plan.replace("priority: 2", "priority: 0.5"), zeta.replace("status: done\n", "status: done\npriority: 5\n")]);
});

test("Escape leaves the cell as it was and writes nothing", async ({ page }) => {
  await open(page);
  await view(page).getByRole("button", { name: "status of Plan" }).click();
  await view(page).getByLabel("status of Plan", { exact: true }).fill("gone");
  await page.keyboard.press("Escape");
  await expect(view(page).getByRole("button", { name: "status of Plan" })).toHaveText("draft");
  await expect(view(page).getByRole("button", { name: "status of Plan" })).toBeFocused();
  expect(await sent(page, "readNote")).toEqual([]);
  expect(await sent(page, "writeNote")).toEqual([]);
});

test("a cell left as it was writes nothing", async ({ page }) => {
  await open(page);
  await view(page).getByRole("button", { name: "status of Plan" }).click();
  await view(page).getByLabel("status of Plan", { exact: true }).press("Enter");
  await expect(view(page).getByRole("button", { name: "status of Plan" })).toBeFocused();
  expect(await sent(page, "readNote")).toEqual([]);
});

test("a field being typed in outlasts the table drawing again", async ({ page }) => {
  await open(page, { writeDelay: 300 });
  await edit(page, "status of Plan", "done");
  await view(page).getByRole("button", { name: "status of Zeta" }).click();
  const field = view(page).getByLabel("status of Zeta", { exact: true });
  await field.fill("doing");
  await expect(view(page), "the redraw after Plan's write waits").toHaveAttribute("data-waiting", /views:/);
  await expect(field).toHaveValue("doing");
  await field.press("Enter");
  await expect.poll(async () => ((await sent(page, "writeNote")) as unknown as { text: string }[]).map((write) => write.text)).toEqual([plan.replace("status: draft", "status: done"), zeta.replace("status: done", "status: doing")]);
  await expect(view(page)).not.toHaveAttribute("data-waiting", /./);
});

test("a write native refuses says why, and leaves nothing for Undo", async ({ page }) => {
  await open(page, { write: { problem: "Projects/Plan.md changed on disk, so Margin left it alone." } });
  await edit(page, "status of Plan", "done");
  await expect(page.locator(".toast")).toHaveText("Projects/Plan.md changed on disk, so Margin left it alone.");
  await page.keyboard.press("Meta+z");
  expect(await sent(page, "undoNoteWrite")).toEqual([]);
  expect(await flushed(page)).toBeNull();
});

test("the name and file columns do not edit", async ({ page }) => {
  await open(page);
  await expect(view(page).getByRole("button", { name: "Plan", exact: true })).toHaveCount(1);
  await expect(view(page).getByRole("button", { name: /of Plan$/ })).toHaveCount(2);
});
