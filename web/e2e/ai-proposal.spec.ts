import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": a reply is a proposal, and the note changes only on Accept.
const text = "one two three four five six seven\n";

async function open(page: Page, note = text): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

async function startRun(page: Page): Promise<void> {
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await expect(proposal(page)).toBeVisible();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const doc = (page: Page) => page.locator(".cm-content .cm-line").first();
const reply = (page: Page, chunk: string) => receive(page, { type: "aiText", run: 1, text: chunk });
const done = (page: Page, kind = "done", reason?: string) => receive(page, { type: "aiDone", run: 1, finish: { kind, ...(reason ? { reason } : {}) } });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: { type: string }[] }).__sent.filter((message) => message.type === wanted), type);

test("a reply streams into the proposal and the note's text does not change", async ({ page }) => {
  await open(page);
  await startRun(page);
  await expect(doc(page)).toHaveText("one two three four five six seven");
  await reply(page, "one dos ");
  await expect(proposal(page)).toContainText("one dos");
  await expect(doc(page)).toHaveText("one two three four five six seven");
  await reply(page, "three four five six seven");
  await done(page);
  await expect(doc(page)).toHaveText("one two three four five six seven");
});

test("Esc stops a run, keeps what arrived marked Stopped, and the note stays as it was", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "one dos three");
  await page.keyboard.press("Escape");
  await expect(proposal(page)).toContainText("Stopped");
  await expect(proposal(page)).toContainText("dos");
  await expect(doc(page)).toHaveText("one two three four five six seven");
  expect(await sent(page, "aiCancel")).toEqual([{ type: "aiCancel", run: 1 }]);
  await done(page, "cancelled");
  await expect(proposal(page)).toContainText("Stopped");
  await expect(doc(page)).toHaveText("one two three four five six seven");
});

test("text that arrives after a stop is dropped", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "one dos");
  await page.keyboard.press("Escape");
  await reply(page, " late");
  await expect(proposal(page)).not.toContainText("late");
});

test("Esc on a finished proposal discards it and leaves the note", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "one dos three four five six seven");
  await done(page);
  await page.keyboard.press("Escape");
  await expect(proposal(page)).toHaveCount(0);
  await expect(doc(page)).toHaveText("one two three four five six seven");
});

test("a failure says why, and a click on Discard clears it", async ({ page }) => {
  await open(page);
  await startRun(page);
  await done(page, "failed", "Claude is busy. Try again soon.");
  await expect(proposal(page)).toContainText("Claude is busy. Try again soon.");
  await proposal(page).getByRole("button", { name: "Discard" }).click();
  await expect(proposal(page)).toHaveCount(0);
});

test("a stopped partial reply leaves the rest of the text alone when accepted", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "one dos three");
  await page.keyboard.press("Escape");
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(doc(page)).toHaveText("one dos three four five six seven");
});

test("accepting one hunk of three puts that change alone in the note, and one ⌘Z takes it back", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three cuatro five six siete");
  await done(page);
  await expect(proposal(page).getByRole("button", { name: /^Accept change/ })).toHaveCount(3);
  await proposal(page).getByRole("button", { name: "Accept change 2" }).click();
  await expect(doc(page)).toHaveText("one two three cuatro five six seven");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  await expect(doc(page)).toHaveText("one two three four five six seven");
});

test("one accept does not merge into the typing before it in undo", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("zero ");
  await startRun(page);
  await reply(page, "ZERO one two three four five six seven");
  await done(page);
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
  await expect(doc(page)).toHaveText("ZERO one two three four five six seven");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  await expect(doc(page)).toHaveText("zero one two three four five six seven");
});

test("rejecting a hunk leaves the note and the other hunks", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three cuatro five six siete");
  await done(page);
  await proposal(page).getByRole("button", { name: "Reject change 1" }).click();
  await proposal(page).getByRole("button", { name: "Accept change 3" }).click();
  await expect(doc(page)).toHaveText("one two three four five six siete");
});

test("Accept All takes every pending hunk in one undo step and closes the proposal", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three cuatro five six siete");
  await done(page);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(doc(page)).toHaveText("uno two three cuatro five six siete");
  await expect(proposal(page)).toHaveCount(0);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  await expect(doc(page)).toHaveText("one two three four five six seven");
});

test("⌘↩ accepts all", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three four five six seven");
  await done(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+Enter");
  await expect(doc(page)).toHaveText("uno two three four five six seven");
});

test("Edit changes what a hunk would insert", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three four five six seven");
  await done(page);
  await proposal(page).getByRole("button", { name: "Edit change 1" }).click();
  await proposal(page).getByRole("textbox", { name: "Edit change 1" }).fill("uno");
  await page.keyboard.press("Enter");
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
  await expect(doc(page)).toHaveText("uno two three four five six seven");
});

test("Side by Side shows both versions", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three four five six seven");
  await done(page);
  await proposal(page).getByRole("button", { name: "Side by Side" }).click();
  await expect(proposal(page).locator(".cm-proposal-before")).toHaveText("one two three four five six seven");
  await expect(proposal(page).locator(".cm-proposal-after")).toHaveText("uno two three four five six seven");
});

test("an insertion sits on the chosen surface and a deletion is struck through in the secondary color", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three four five six seven");
  await done(page);
  const seen = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "var(--chosen)";
    probe.style.color = "var(--secondary-label)";
    document.body.append(probe);
    const want = getComputedStyle(probe);
    const [surface, color] = [want.backgroundColor, want.color];
    probe.remove();
    const ins = document.querySelector(".cm-proposal-ins");
    const del = document.querySelector(".cm-proposal-del");
    if (!ins || !del) throw new Error("no hunk drawn");
    return { surface, color, ins: getComputedStyle(ins).backgroundColor, del: getComputedStyle(del).color, line: getComputedStyle(del).textDecorationLine, border: getComputedStyle(ins).borderTopWidth };
  });
  expect(seen.ins).toBe(seen.surface);
  expect(seen.del).toBe(seen.color);
  expect(seen.line).toBe("line-through");
  expect(seen.border).toBe("0px");
});

// M25.8: the note can change under a proposal.
async function readyProposal(page: Page, note = text, replyText = "uno two three cuatro five six siete"): Promise<void> {
  await open(page, note);
  await startRun(page);
  await reply(page, replyText);
  await done(page);
}

async function caretAfter(page: Page, words: string): Promise<void> {
  const position = await page.evaluate((target) => {
    const walker = document.createTreeWalker(document.querySelector(".cm-content .cm-line") as Node, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(target) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at + target.length);
      range.setEnd(node, at + target.length);
      const box = range.getBoundingClientRect();
      return { x: box.left, y: (box.top + box.bottom) / 2 };
    }
    throw new Error(`no ${target}`);
  }, words);
  await page.mouse.click(position.x, position.y);
}

test("typing inside one hunk stales it alone, and it refuses Accept", async ({ page }) => {
  await readyProposal(page);
  await caretAfter(page, "fo");
  await page.keyboard.type("x");
  await expect(doc(page)).toHaveText("one two three foxur five six seven");
  await expect(proposal(page).getByRole("button", { name: "Accept change 2" })).toHaveCount(0);
  await expect(proposal(page)).toContainText("Text changed");
  await expect(proposal(page).getByRole("button", { name: "Accept change 1" })).toHaveCount(1);
  await expect(proposal(page).getByRole("button", { name: "Accept change 3" })).toHaveCount(1);
});

test("typing right beside a hunk leaves it pending, and it still lands in the right place", async ({ page }) => {
  await readyProposal(page);
  await caretAfter(page, "three ");
  await page.keyboard.type("!");
  await expect(doc(page)).toHaveText("one two three !four five six seven");
  await proposal(page).getByRole("button", { name: "Accept change 2" }).click();
  await expect(doc(page)).toHaveText("one two three !cuatro five six seven");
});

test("Accept All leaves a stale hunk alone", async ({ page }) => {
  await readyProposal(page);
  await caretAfter(page, "fo");
  await page.keyboard.type("x");
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(doc(page)).toHaveText("uno two three foxur five six siete");
});

test("typing above the text while the reply is still writing moves the hunks with it", async ({ page }) => {
  await open(page, "top line\n\none two three\n");
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Shift+Meta+ArrowRight");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await reply(page, "one dos three");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("new ");
  await done(page);
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
  await expect(page.locator(".cm-content .cm-line").nth(0)).toHaveText("new top line");
  await expect(page.locator(".cm-content .cm-line").nth(2)).toHaveText("one dos three");
});

test("an edit inside the text while the reply is writing stales the hunk it lands on", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "uno two three four five six seven");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("x");
  await done(page);
  await expect(proposal(page).getByRole("button", { name: "Accept change 1" })).toHaveCount(0);
  await expect(proposal(page)).toContainText("Text changed");
});

test("a note changed on disk stales every hunk", async ({ page }) => {
  await readyProposal(page);
  await page.waitForTimeout(500);
  await receive(page, { type: "applyExternalText", id: "A.md", text: "one two three four five six seven, from vim\n" });
  await expect(doc(page)).toHaveText("one two three four five six seven, from vim");
  await expect(proposal(page).getByRole("button", { name: /^Accept change/ })).toHaveCount(0);
  await expect(proposal(page).getByRole("button", { name: "Accept All" })).toHaveCount(0);
});

test("switching notes stops a run that is writing, and text for it goes nowhere", async ({ page }) => {
  await open(page);
  await startRun(page);
  await reply(page, "one dos");
  await receive(page, { type: "openDocument", id: "B.md", epoch: 2, text: "other note\n", profile: "all" });
  await reply(page, " late");
  await expect(doc(page)).toHaveText("other note");
  await expect(proposal(page)).toHaveCount(0);
  expect(await sent(page, "aiCancel")).toEqual([{ type: "aiCancel", run: 1 }]);
});

test("a new run replaces the proposal", async ({ page }) => {
  await readyProposal(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Shorten" }).click();
  await expect(proposal(page)).toContainText("Writing");
  await expect(proposal(page)).toHaveCount(1);
});

// M25.9: code checks protected details, not the model.
test("a hunk that changes a number says so, and Accept All leaves it pending", async ({ page }) => {
  await open(page, "teh flight cost 420 dollars\n");
  await startRun(page);
  await reply(page, "the flight cost 430 dollars");
  await done(page);
  await expect(proposal(page)).toContainText("Number changed");
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(doc(page)).toHaveText("the flight cost 420 dollars");
  await expect(proposal(page)).toHaveCount(1);
  await proposal(page).getByRole("button", { name: /^Accept change/ }).click();
  await expect(doc(page)).toHaveText("the flight cost 430 dollars");
  await expect(proposal(page)).toHaveCount(0);
});

// Plain words, so no protected-detail flag holds the passage back and only the hunk guard can.
const guarded = "keep this\n\n<!-- margin:protect -->\nprivate words  \n<!-- /margin:protect -->\n\nfix teh rest\n";

test("a marked passage goes out as a placeholder and comes back byte for byte", async ({ page }) => {
  await open(page, guarded);
  await startRun(page);
  const [run] = (await sent(page, "aiRun")) as unknown as { text: string }[];
  expect(run?.text).toBe("keep this\n\n⟦margin-protected-1⟧\n\nfix teh rest\n");
  await reply(page, "keep this\n\n⟦margin-protected-1⟧\n\nfix the rest");
  await expect(proposal(page)).toContainText("private words");
  await expect(proposal(page)).not.toContainText("margin-protected");
  await done(page);
  await proposal(page).getByRole("button", { name: "Side by Side" }).click();
  await expect(proposal(page).locator(".cm-proposal-after")).toContainText("private words");
  await expect(proposal(page).locator(".cm-proposal-after")).not.toContainText("margin-protected");
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(page.locator(".cm-content")).toContainText("private words");
  await expect(page.locator(".cm-content")).toContainText("fix the rest");
  const text = await page.evaluate(async () => {
    const reply = (await (window as unknown as { margin: { receive(m: unknown): Promise<{ text: string } | null> } }).margin.receive({ type: "flush" })) as { text: string } | null;
    return reply?.text;
  });
  expect(text).toBe(guarded.replace("teh", "the"));
});

test("a reply that drops a marked passage cannot touch it", async ({ page }) => {
  await open(page, guarded);
  await startRun(page);
  await reply(page, "keep this\n\nfix the rest");
  await done(page);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  await expect(page.locator(".cm-content")).toContainText("private words");
});

// M25-P1-1: the markers can sit outside the slice a run reads.
test("a selection inside a marked passage sends nothing and says why", async ({ page }) => {
  await open(page, guarded);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Meta+ArrowRight");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await expect(proposal(page)).toContainText("This text is protected, so it stays out of AI.");
  expect(await sent(page, "aiRun")).toEqual([]);
});

test("a section that starts inside a passage takes the whole passage, as a placeholder", async ({ page }) => {
  const note = "<!-- margin:protect -->\n# Inside\n\nprivate words\n<!-- /margin:protect -->\n\nafter this\n";
  await open(page, note);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await expect(proposal(page)).toBeVisible();
  const [run] = (await sent(page, "aiRun")) as unknown as { text: string }[];
  expect(run?.text).not.toContain("private words");
  expect(run?.text).toContain("⟦margin-protected-1⟧");
});

// M25-P2-1.
test("a read-only note offers no AI", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all", readOnly: "Margin can only edit UTF-8 and UTF-16 files." });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+j");
  await expect(page.getByRole("dialog", { name: "Commands" })).toHaveCount(0);
  await receive(page, { type: "showPalette" });
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" })).toHaveCount(0);
});
