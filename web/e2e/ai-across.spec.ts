import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": one review list for a change across notes, and nothing is written before Apply.
const notes = {
  "A.md": { text: "Acme ships in May\n", digest: "da" },
  "B.md": { text: "Ask Acme about it\n", digest: "db" },
  "C.md": { text: "No match here\n", digest: "dc" },
};

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page, options: { claude?: boolean; provider?: string; refused?: string; context?: unknown[]; held?: unknown[] } = {}): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page, { noteIds: Object.keys(notes) });
  await page.evaluate(
    ({ notes, refused, context, held }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; ids?: string[]; edits?: { id: string }[] }): Promise<unknown> } } } }).webkit.messageHandlers.margin;
      const original = margin.postMessage;
      let applied: string[] = [];
      margin.postMessage = (message) => {
        if (message.type === "aiAcrossRead") {
          const pushed = original(message);
          void pushed;
          return Promise.resolve({
            context,
            notes: (message.ids ?? []).map((id) => (id === refused ? { id, problem: `${id} is kept out of AI.` } : { id, ...(notes as Record<string, object>)[id] })),
          });
        }
        if (message.type === "aiAcrossApply") {
          void original(message);
          applied = (message.edits ?? []).map(({ id }) => id).filter((id) => !(held as { id: string }[]).some((row) => row.id === id));
          return Promise.resolve({ applied, held });
        }
        if (message.type === "aiAcrossUndo") {
          void original(message);
          return Promise.resolve({ applied, held: [] });
        }
        return original(message);
      };
    },
    { notes, refused: options.refused, context: options.context ?? [], held: options.held ?? [] },
  );
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: notes["A.md"].text, profile: "all" });
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06", ...(options.provider ? { provider: options.provider } : {}) };
  await receive(page, { type: "setAI", enabled: true, ...(options.claude ? { claude } : {}) });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Change Across Notes" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

async function start(page: Page, ask = "Rename Acme to Apex"): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: /^Change Across Notes/ }).click();
  await page.getByRole("textbox", { name: "What should change?" }).fill(ask);
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
}

async function pick(page: Page, ...ids: string[]): Promise<void> {
  for (const id of ids) await sheet(page).getByRole("checkbox", { name: id }).click();
  await sheet(page).getByRole("button", { name: /^Review/ }).click();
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

test("the list holds every note, and Review counts what is ticked", async ({ page }) => {
  await open(page);
  await start(page);
  await expect(sheet(page).getByRole("checkbox")).toHaveCount(3);
  await expect(sheet(page).getByRole("button", { name: /^Review/ })).toBeDisabled();
  await sheet(page).getByRole("checkbox", { name: "A.md" }).click();
  await sheet(page).getByRole("checkbox", { name: "B.md" }).click();
  await expect(sheet(page).getByRole("button", { name: "Review 2 notes" })).toBeEnabled();
});

test("typing filters the list and keeps what is ticked", async ({ page }) => {
  await open(page);
  await start(page);
  await sheet(page).getByRole("checkbox", { name: "A.md" }).click();
  await sheet(page).getByRole("textbox", { name: "Filter notes" }).fill("b.md");
  await expect(sheet(page).getByRole("checkbox")).toHaveCount(1);
  await sheet(page).getByRole("checkbox", { name: "B.md" }).click();
  await expect(sheet(page).getByRole("button", { name: "Review 2 notes" })).toBeEnabled();
});

test("each chosen note runs in turn with the note's id and the ask", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md", "B.md");
  await answer(page, ["Apex ships in May", "Ask Apex about it"]);
  const runs = await sent(page, "aiRun");
  expect(runs.map(({ command, scope, text, detail, note }) => ({ command, scope, text, detail, note }))).toEqual([
    { command: "ai.across", scope: "note", text: "Acme ships in May\n", detail: "Rename Acme to Apex", note: "A.md" },
    { command: "ai.across", scope: "note", text: "Ask Acme about it\n", detail: "Rename Acme to Apex", note: "B.md" },
  ]);
});

test("one list groups hunks by note, and nothing goes to native before Apply", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md", "B.md");
  await answer(page, ["Apex ships in May", "Ask Apex about it"]);
  await expect(sheet(page).getByRole("group", { name: "A.md" })).toContainText("Apex ships in May");
  await expect(sheet(page).getByRole("group", { name: "B.md" })).toContainText("Ask AcmeApex about it");
  expect(await sent(page, "aiAcrossApply")).toEqual([]);
});

test("per-hunk and per-note choices decide what Apply sends", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md", "B.md");
  await answer(page, ["Apex ships in May", "Ask Apex about it"]);
  await sheet(page).getByRole("group", { name: "A.md" }).getByRole("button", { name: "Accept Note" }).click();
  await sheet(page).getByRole("group", { name: "B.md" }).getByRole("button", { name: "Reject change 1" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  const [apply] = await sent(page, "aiAcrossApply");
  const edits = apply?.edits as { id: string; digest: string; text: string; authorship: { quote: string; source: { kind: string } }[] }[];
  expect(edits.map(({ id, digest, text }) => ({ id, digest, text }))).toEqual([{ id: "A.md", digest: "da", text: "Apex ships in May\n" }]);
  expect(edits[0]?.authorship.map(({ quote, source }) => [quote, source.kind])).toEqual([["Apex", "ai"]]);
});

test("a note that changed on disk is held back and says why", async ({ page }) => {
  await open(page, { held: [{ id: "B.md", reason: "B.md changed on disk, so Margin left it alone." }] });
  await start(page);
  await pick(page, "A.md", "B.md");
  await answer(page, ["Apex ships in May", "Ask Apex about it"]);
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: "Apply 2 changes" }).click();
  await expect(sheet(page)).toContainText("Changed 1 note.");
  await expect(sheet(page)).toContainText("B.md changed on disk, so Margin left it alone.");
});

test("one Undo asks native to restore the set", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md");
  await answer(page, ["Apex ships in May"]);
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  await sheet(page).getByRole("button", { name: "Undo" }).click();
  await expect(sheet(page)).toContainText("Restored 1 note.");
  expect(await sent(page, "aiAcrossUndo")).toHaveLength(1);
});

test("a note kept out of AI shows why, and only the others run", async ({ page }) => {
  await open(page, { refused: "B.md" });
  await start(page);
  await pick(page, "A.md", "B.md");
  await answer(page, ["Apex ships in May"]);
  await expect(sheet(page).getByRole("group", { name: "B.md" })).toContainText("B.md is kept out of AI.");
  expect(await sent(page, "aiRun")).toHaveLength(1);
});

test("protected passages go out as placeholders and come back", async ({ page }) => {
  const secret = "<!-- margin:protect -->Acme secret<!-- /margin:protect -->";
  notes["C.md"] = { text: `${secret}\nAcme here\n`, digest: "dc" };
  await open(page);
  await start(page);
  await pick(page, "C.md");
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  const [run] = await sent(page, "aiRun");
  expect(run?.text).toBe("⟦margin-protected-1⟧\nAcme here\n");
  await receive(page, { type: "aiText", run: run?.run, text: "⟦margin-protected-1⟧\nApex here" });
  await receive(page, { type: "aiDone", run: run?.run, finish: { kind: "done" } });
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  const [apply] = await sent(page, "aiAcrossApply");
  expect((apply?.edits as { text: string }[])[0]?.text).toBe(`${secret}\nApex here\n`);
  notes["C.md"] = { text: "No match here\n", digest: "dc" };
});

test("a run that fails says so on its note and the rest carry on", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md", "B.md");
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await receive(page, { type: "aiDone", run: (await sent(page, "aiRun"))[0]?.run, finish: { kind: "failed", reason: "Claude is busy." } });
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(2);
  await receive(page, { type: "aiText", run: (await sent(page, "aiRun"))[1]?.run, text: "Ask Apex about it" });
  await receive(page, { type: "aiDone", run: (await sent(page, "aiRun"))[1]?.run, finish: { kind: "done" } });
  await expect(sheet(page).getByRole("group", { name: "A.md" })).toContainText("Claude is busy.");
  await expect(sheet(page).getByRole("group", { name: "B.md" })).toContainText("Apex");
});

test("with Claude, one line shows the notes, the words and the cost before anything runs", async ({ page }) => {
  await open(page, { claude: true, context: [{ title: "Project instructions", words: 2, bytes: 20 }] });
  await start(page);
  await pick(page, "A.md", "B.md");
  await expect(sheet(page)).toContainText("Claude gets 2 notes and Project instructions, 10 words, an estimated cost of under $0.01, before thinking.");
  expect(await sent(page, "aiRun")).toEqual([]);
  await sheet(page).getByRole("button", { name: "Send" }).click();
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
});

// M41.19: the change's own model, when the folder names one, prices it.
test("a model the folder names for Change Across Notes prices it", async ({ page }) => {
  await open(page, { claude: true });
  await receive(page, { type: "savedCommands", list: [], models: [{ command: "ai.across", model: "claude-haiku-5-5", rates: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  await start(page);
  await pick(page, "A.md");
  await expect(sheet(page)).toContainText("Claude gets 1 note, 4 words, an estimated cost of about $9.25, before thinking.");
});

// M41.15: another hosted provider's name heads the same line.
test("with OpenAI, the line names OpenAI", async ({ page }) => {
  await open(page, { claude: true, provider: "OpenAI" });
  await start(page);
  await pick(page, "A.md");
  await expect(sheet(page)).toContainText("OpenAI gets 1 note, 4 words, an estimated cost of under $0.01, before thinking.");
});

test("Stop cancels the run in flight and starts no more", async ({ page }) => {
  await open(page);
  await start(page);
  await pick(page, "A.md", "B.md");
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await sheet(page).getByRole("button", { name: "Stop" }).click();
  await expect.poll(async () => (await sent(page, "aiCancel")).length).toBe(1);
  await receive(page, { type: "aiDone", run: (await sent(page, "aiRun"))[0]?.run, finish: { kind: "cancelled" } });
  await expect(sheet(page).getByRole("group", { name: "A.md" })).toContainText("Stopped");
  expect(await sent(page, "aiRun")).toHaveLength(1);
});

test("Esc closes the sheet and focus returns to the note", async ({ page }) => {
  await open(page);
  await start(page);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await page.keyboard.type("x");
  await expect(page.locator(".cm-line").first()).toContainText("x");
});
