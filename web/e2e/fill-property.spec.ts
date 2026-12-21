import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M41.12: Fill Property with AI, from a base column's menu. It asks what to write, runs that over each
// row's note, and ends in Change Across Notes' review with one hunk per note on the property's line.
// Nothing reaches a file before Apply. Native's replies are this spec's.

const base = "properties:\n  summary:\n    displayName: Summary\nviews:\n  - type: table\n    name: Piers\n    order: [file.name, summary, status]\n";
const note = `# Piers\n\n\`\`\`base\n${base}\`\`\`\n`;
const notes = {
  "Pier.md": { text: "---\nstatus: draft\nsummary: Old words\n---\nThe pier runs forty metres.\n", digest: "dp" },
  "Lamps.md": { text: "---\nstatus: done\n---\nThe lamps are lit at dusk.\n", digest: "dl" },
  "Private.md": { problem: "This note says ai: false, so it stays out of AI." },
};
const rows = {
  rows: [
    { id: "Pier.md", values: { "file.name": { text: "Pier" }, summary: { text: "Old words" }, status: { text: "draft" } } },
    { id: "Lamps.md", values: { "file.name": { text: "Lamps" }, status: { text: "done" } } },
    { id: "Private.md", values: { "file.name": { text: "Private" } } },
  ],
  unreadable: [],
};

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page, ai = true): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ({ answer, notes }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; ids?: string[]; edits?: { id: string }[] }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => {
        const recorded = previous(message);
        if (message.type === "evaluateBase") return Promise.resolve(answer);
        if (message.type === "aiAcrossRead") return Promise.resolve({ context: [], notes: (message.ids ?? []).map((id) => ({ id, ...(notes as Record<string, object>)[id] })) });
        if (message.type === "aiAcrossApply") return Promise.resolve({ applied: (message.edits ?? []).map(({ id }) => id), held: [] });
        return recorded;
      };
    },
    { answer: rows, notes },
  );
  if (ai) await receive(page, { type: "setAI", enabled: true });
  await receive(page, { type: "openDocument", id: "Piers.md", epoch: 1, text: note, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await expect(view(page).getByRole("row")).toHaveCount(4);
}

const view = (page: Page) => page.getByRole("region", { name: "Piers" }).first();
const sheet = (page: Page) => page.getByRole("dialog", { name: "Fill Property with AI" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

async function fill(page: Page, ask = "a one-line summary"): Promise<void> {
  await view(page).getByRole("button", { name: "Summary column" }).click();
  await view(page).getByRole("menuitem", { name: "Fill Property with AI…" }).click();
  await page.getByRole("textbox", { name: "What to write in Summary?" }).fill(ask);
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
}

/** Answers each run the page sent, in order, as native would. */
async function answer(page: Page, replies: string[]): Promise<void> {
  for (const [at, reply] of replies.entries()) {
    await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(at + 1);
    const run = (await sent(page, "aiRun"))[at]?.run;
    await receive(page, { type: "aiText", run, text: reply });
    await receive(page, { type: "aiDone", run, finish: { kind: "done" } });
  }
}

test("each row's note gets one hunk on its summary line, a note kept out of AI is skipped, and nothing is written before Apply", async ({ page }) => {
  await open(page);
  await fill(page);
  expect((await sent(page, "aiAcrossRead")).map(({ ids }) => ids)).toEqual([["Pier.md", "Lamps.md", "Private.md"]]);
  await answer(page, ["A pier forty metres long.\n", 'summary: "Lamps lit at dusk."']);
  expect((await sent(page, "aiRun")).map(({ run: _run, ...rest }) => rest)).toEqual([
    { type: "aiRun", command: "ai.fillProperty", scope: "note", text: notes["Pier.md"].text, detail: "a one-line summary", note: "Pier.md", property: "summary" },
    { type: "aiRun", command: "ai.fillProperty", scope: "note", text: notes["Lamps.md"].text, detail: "a one-line summary", note: "Lamps.md", property: "summary" },
  ]);
  const pier = sheet(page).getByRole("group", { name: "Pier.md" });
  await expect(pier.locator(".across-hunk")).toHaveCount(1);
  await expect(pier.locator(".across-hunk del")).toHaveText("Old words");
  await expect(pier.locator(".across-hunk ins")).toHaveText("A pier forty metres long.");
  const lamps = sheet(page).getByRole("group", { name: "Lamps.md" });
  await expect(lamps.locator(".across-hunk")).toHaveCount(1);
  await expect(lamps.locator(".across-hunk ins")).toHaveText("summary: Lamps lit at dusk.\n");
  await expect(sheet(page).getByRole("group", { name: "Private.md" })).toContainText("Skipped. This note says ai: false, so it stays out of AI.");
  expect(await sent(page, "aiAcrossApply")).toEqual([]);
  expect(await sent(page, "writeNote")).toEqual([]);
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: "Apply 2 changes" }).click();
  await expect(sheet(page)).toContainText("Changed 2 notes.");
  const applied = (await sent(page, "aiAcrossApply")) as unknown as { edits: { id: string; digest: string; text: string }[] }[];
  expect(applied.map(({ edits }) => edits.map(({ id, digest, text }) => ({ id, digest, text })))).toEqual([
    [
      { id: "Pier.md", digest: "dp", text: "---\nstatus: draft\nsummary: A pier forty metres long.\n---\nThe pier runs forty metres.\n" },
      { id: "Lamps.md", digest: "dl", text: "---\nstatus: done\nsummary: Lamps lit at dusk.\n---\nThe lamps are lit at dusk.\n" },
    ],
  ]);
});

test("a rejected hunk leaves its note out of Apply", async ({ page }) => {
  await open(page);
  await fill(page);
  await answer(page, ["A pier forty metres long.", "Lamps lit at dusk."]);
  await sheet(page).getByRole("group", { name: "Pier.md" }).getByRole("button", { name: "Accept change 1" }).click();
  await sheet(page).getByRole("group", { name: "Lamps.md" }).getByRole("button", { name: "Reject change 1" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  const applied = (await sent(page, "aiAcrossApply")) as unknown as { edits: { id: string }[] }[];
  expect(applied.map(({ edits }) => edits.map(({ id }) => id))).toEqual([["Pier.md"]]);
});

test("the column menu shows on a property's column only, and only with AI on", async ({ page }) => {
  await open(page, false);
  await expect(view(page).getByRole("button", { name: "Summary column" })).toHaveCount(0);
  await receive(page, { type: "setAI", enabled: true });
  await expect(view(page).getByRole("button", { name: "Summary column" })).toHaveCount(1);
  await expect(view(page).getByRole("button", { name: "status column" })).toHaveCount(1);
  await expect(view(page).getByRole("button", { name: /column$/ })).toHaveCount(2);
  await view(page).getByRole("button", { name: "Summary column" }).click();
  await page.keyboard.press("Escape");
  await expect(view(page).getByRole("menu")).toHaveCount(0);
});
