import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M14.14: the answer column beside the lines of a calc scope, and the four ways to copy an answer.
async function openNote(page: Page, text: string, caret = 0): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Budget.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
}

async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text;
}

async function copied(page: Page): Promise<string[]> {
  return ((await sent(page)) as { type: string; text?: string }[]).filter((message) => message.type === "copyText").map((message) => message.text ?? "");
}

const fence = (...lines: string[]) => ["```calc", ...lines, "```"].join("\n");
const answers = (page: Page) => page.locator(".cm-answer");
const budget = `Shopping\n\n${fence("rent = $1,850", "food = $420", "rent + food", "a note to self", "30 EUR to AED")}\n\nOutside 2 + 2`;

test("each line of a calc scope shows its answer at the line's right edge, a missing rate says so, and lines outside show nothing", async ({ page }) => {
  await openNote(page, budget);
  await expect(answers(page)).toHaveText(["$1,850", "$420", "$2,270.00", "no EUR rate"]);
  await expect(page.locator(".cm-answer-reason")).toHaveText(["no EUR rate"]);
  // A line that only says why it has no answer is in the tertiary label color.
  const colors = await page.locator(".cm-answer-reason").evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--tertiary-label)";
    node.parentElement?.append(probe);
    const tertiary = getComputedStyle(probe).color;
    probe.remove();
    return { reason: getComputedStyle(node).color, tertiary };
  });
  expect(colors.reason).toBe(colors.tertiary);
  // The column is sized to its widest answer, which shows whole.
  const fits = await page.locator(".cm-answer-reason").evaluate((node: HTMLElement) => {
    const shown = node.getBoundingClientRect().width;
    node.style.maxWidth = "none";
    const whole = node.getBoundingClientRect().width;
    node.style.maxWidth = "";
    return { shown, whole };
  });
  expect(fits.whole).toBeLessThanOrEqual(fits.shown);
  const line = page.locator(".cm-line", { hasText: "rent + food" });
  const [box, answer] = [await line.boundingBox(), await line.locator(".cm-answer").boundingBox()];
  if (box === null || answer === null) throw new Error("the line or its answer has no box");
  expect(Math.abs(box.x + box.width - (answer.x + answer.width))).toBeLessThan(4);
  expect(Math.abs(box.y - answer.y)).toBeLessThan(2);
});

test("the column is as wide as the widest answer from 8 to 30 characters, and a longer answer ends in an ellipsis with its full value on hover", async ({ page }) => {
  await openNote(page, `${fence("2 + 2")}\n\n${fence("March 12, 2023 as EEEE, MMMM d, yyyy, EEEE MMMM")}`);
  const short = page.locator(".cm-line", { hasText: "2 + 2" });
  const long = page.locator(".cm-line", { hasText: "March 12" });
  expect(await short.getAttribute("style")).toContain("--answer-width: 8ch");
  expect(await long.getAttribute("style")).toContain("--answer-width: 30ch");
  const full = "Sunday, March 12, 2023, Sunday March";
  const cut = long.locator(".cm-answer");
  await expect(cut).toHaveAttribute("title", full);
  expect(await cut.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
});

test("a line that wraps keeps its answer on its first row", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 600 });
  const words = "the apartment with heating, water, internet and the parking spot under the building comes to";
  await openNote(page, fence(`${words} 1850 + 420`));
  const line = page.locator(".cm-line", { hasText: "parking spot" });
  const [box, answer] = [await line.boundingBox(), await line.locator(".cm-answer").boundingBox()];
  if (box === null || answer === null) throw new Error("the line or its answer has no box");
  expect(box.height).toBeGreaterThan(answer.height * 2);
  expect(Math.abs(box.y - answer.y)).toBeLessThan(2);
  await expect(line.locator(".cm-answer")).toHaveText("2,270");
  // The text wraps short of the column, so no row of it runs under the answer.
  const rights = await line.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: (text) => (text.parentElement?.closest(".cm-answer") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const ends: number[] = [];
    for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(text);
      ends.push(...[...range.getClientRects()].map((rect) => rect.right));
    }
    return ends;
  });
  expect(rights.length).toBeGreaterThan(0);
  expect(Math.max(...rights)).toBeLessThanOrEqual(answer.x);
});

test("in a narrow editor the column takes at most half of each line, so a heading breaks between words", async ({ page }) => {
  // The editor's width in a 480-point panel with the note list showing.
  await page.setViewportSize({ width: 232, height: 600 });
  await openNote(page, "---\ncalc: true\n---\n# Trip budget\n\n1/3 + 1/4\n$2,280 * 1");
  await expect(answers(page)).toHaveCount(2);
  const lines = await page.locator(".cm-line.cm-calc").evaluateAll((all) =>
    all.map((line) => {
      const style = getComputedStyle(line);
      return { padding: parseFloat(style.paddingRight), width: line.clientWidth };
    }),
  );
  expect(lines.length).toBeGreaterThan(2);
  expect(lines.filter(({ padding, width }) => padding > width / 2)).toEqual([]);
  // Each word of the heading sits on one row.
  const broken = await page.locator(".cm-line", { hasText: "Trip" }).evaluate((line) => {
    const words: string[] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
      for (const match of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) words.push(match[0]);
      }
    }
    return words;
  });
  expect(broken).toEqual([]);
  // An answer cut by the narrower column stays inside it, and keeps its full value on hover.
  const third = page.locator(".cm-line", { hasText: "1/3" });
  const inside = await third.evaluate((line) => {
    const answer = line.querySelector(".cm-answer");
    if (answer === null) throw new Error("no answer on the line");
    const column = line.getBoundingClientRect().right - parseFloat(getComputedStyle(line).paddingRight);
    return answer.getBoundingClientRect().left >= column;
  });
  expect(inside).toBe(true);
  await expect(third.locator(".cm-answer")).toHaveAttribute("title", "0.5833333333");
});

test("a click on an answer copies it and reads Copied for a second", async ({ page }) => {
  await openNote(page, budget);
  const total = page.locator(".cm-line", { hasText: "rent + food" }).locator(".cm-answer");
  await total.click();
  expect(await copied(page)).toEqual(["$2,270.00"]);
  await expect(total).toHaveText("Copied");
  await expect(total).toHaveText("$2,270.00", { timeout: 2000 });
  await page.locator(".cm-answer-reason").click();
  expect(await copied(page)).toEqual(["$2,270.00"]);
});

test("typing in a line gives it its new answer", async ({ page }) => {
  await openNote(page, budget, budget.indexOf("rent + food") + "rent + food".length);
  await page.locator(".cm-content").focus();
  await page.keyboard.type(" + 1");
  await expect(page.locator(".cm-line", { hasText: "rent + food" }).locator(".cm-answer")).toHaveText("$2,271.00");
});

test("⌥⇧⌘C copies the caret line's answer, and the other commands copy it plain, copy the scope with answers, and insert it", async ({ page }) => {
  await openNote(page, budget, budget.indexOf("rent + food") + 3);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+Alt+Shift+KeyC");
  await receive(page, { type: "runCommand", name: "calc.copyUnformattedAnswer" });
  await receive(page, { type: "runCommand", name: "calc.copyWithAnswers" });
  expect(await copied(page)).toEqual([
    "$2,270.00",
    "2270",
    ["rent = $1,850 | $1,850", "food = $420   | $420", "rent + food   | $2,270.00", "a note to self", "30 EUR to AED"].join("\n"),
  ]);
  await receive(page, { type: "runCommand", name: "calc.insertAnswer" });
  expect(await noteText(page)).toBe(budget.replace("rent + food\n", "rent + food // $2,270.00\n"));
  await expect(answers(page)).toHaveText(["$1,850", "$420", "$2,270.00", "no EUR rate"]);
});

test("hidden syntax on and off show the same answers", async ({ page }) => {
  const text = fence("**rent** = $1,850", "*food* = $420", "rent + food");
  for (const hideSyntax of [true, false]) {
    await openNote(page, text);
    await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax } });
    await expect(answers(page)).toHaveText(["$1,850", "$420", "$2,270.00"]);
  }
});

test("answers follow the region native sends", async ({ page }) => {
  await openNote(page, fence("1.500,5 + 1", "6pm UTC in Berlin"));
  const region = { locale: "de-DE", timeZone: "UTC", decimal: ",", group: "." };
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true, region } });
  await expect(answers(page)).toHaveText(["1.501,5", "19:00"]);
});

test("opening a calc note and reading its answers writes nothing", async ({ page }) => {
  await openNote(page, `---\ncalc: true\n---\nrent = $1,850\nrent * 12`);
  await expect(answers(page)).toHaveText(["$1,850", "$22,200.00"]);
  await page.waitForTimeout(1500);
  expect(((await sent(page)) as { type: string }[]).filter((message) => message.type === "save")).toEqual([]);
});

test("the definitions note native sends gives every scope its values and units, and an empty one takes them away", async ({ page }) => {
  await openNote(page, fence("$550 - discount", "40 lb in watermelons"));
  await expect(answers(page)).toHaveText(["40 lb"]);
  await receive(page, { type: "calcDefinitions", text: "discount = 10%\n1 watermelon = 20 lb\n" });
  await expect(answers(page)).toHaveText(["$495.00", "2 watermelons"]);
  await receive(page, { type: "calcDefinitions", text: "" });
  await expect(answers(page)).toHaveText(["40 lb"]);
});

test("Settings' defaults for notation and decimal places reach every answer", async ({ page }) => {
  await openNote(page, fence("1/3", "3,500,000 * 2"));
  await expect(answers(page)).toHaveText(["0.3333333333", "7M"]);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true, calcNotation: false, calcPlaces: 2 } });
  await expect(answers(page)).toHaveText(["0.33", "7,000,000"]);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true, calcNotation: true } });
  await expect(answers(page)).toHaveText(["0.3333333333", "7M"]);
});
