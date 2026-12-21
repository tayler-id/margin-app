import { expect, test, type Page } from "@playwright/test";
import { checkEdits as check, type Case } from "./edit-cases";
import { openEditorPage, receive } from "./editor-page";

// M24.40: Backspace at the start of a heading's text, and a paste into a list item.

const headings: Case[] = [
  ["## |Title", ["Backspace"], "|Title"],
  ["# |Title", ["Backspace"], "|Title"],
  ["###### |Deep", ["Backspace"], "|Deep"],
  ["Intro\n\n## |Title\n\nBody", ["Backspace"], "Intro\n\n|Title\n\nBody"],
  ["## |Title ##", ["Backspace"], "|Title"],
  ["## |", ["Backspace"], "|"],
  ["## |Title", ["Backspace", "Meta+z"], "## |Title"],
  ["## Ti|tle", ["Backspace"], "## T|tle"],
  ["Intro\n|Title", ["Backspace"], "Intro|Title"],
  ["```\n## |code\n```", ["Backspace"], "```\n##|code\n```"],
  ["## Ti|tle", ["Shift+ArrowLeft", "Shift+ArrowLeft", "Backspace"], "## |tle"],
];

test("Backspace at the start of a heading's text removes its marks, and one undo puts them back", async ({ page }) => {
  await check(page, headings);
});

test("Backspace at the start of a heading's text removes its marks with hidden syntax too", async ({ page }) => {
  await check(page, headings, { hideSyntax: true });
});

const pastes: Case[] = [
  ["- |", ["paste:alpha\nbeta\ngamma"], "- alpha\n- beta\n- gamma|"],
  ["- one|", ["paste:two\nthree"], "- onetwo\n- three|"],
  ["- on|e", ["paste:x\ny"], "- onx\n- y|e"],
  ["- [ ] |", ["paste:milk\neggs"], "- [ ] milk\n- [ ] eggs|"],
  ["- top\n  - |", ["paste:x\ny"], "- top\n  - x\n  - y|"],
  ["1. one\n2. |\n3. last", ["paste:x\ny"], "1. one\n2. x\n3. y|\n4. last"],
  ["- |", ["paste:- a\n- b"], "- a\n- b|"],
  ["- |", ["paste:1. a\n2. b"], "- a\n- b|"],
  ["1. one\n2. |", ["paste:- a\n- b"], "1. one\n2. a\n3. b|"],
  ["- |", ["paste:- a\n  - b\n- c"], "- a\n  - b\n- c|"],
  ["- |", ["paste:* [x] done\n* [ ] open"], "- [x] done\n- [ ] open|"],
  ["- |", ["paste:a\n\nb\n"], "- a\n- b|"],
  ["- |", ["paste:```\ncode\n```"], "- ```\n  code\n  ```|"],
  ["- |", ["paste:just one"], "- just one|"],
  ["- a|", ["paste: b "], "- a b |"],
  ["- |", ["paste:- solo"], "- solo|"],
  ["* |", ["paste:a\nb"], "* a\n* b|"],
  ["- |", ["paste:- a\n  more\n- b"], "- a\n  more\n- b|"],
  ["- |", ["paste:alpha\nbeta", "Meta+z"], "- |"],
  ["|", ["paste:alpha\nbeta"], "alpha\nbeta|"],
  ["- a\n\n```\n|\n```", ["paste:x\ny"], "- a\n\n```\nx\ny|\n```"],
];

test("a paste of several lines into a list item continues the list", async ({ page }) => {
  await check(page, pastes);
});

test("a paste into a list item continues the list with hidden syntax too", async ({ page }) => {
  await check(page, pastes, { hideSyntax: true });
});

async function pasteHTML(page: Page, html: string, plain: string): Promise<void> {
  await page.evaluate(({ html, plain }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, { html, plain });
}

test("a web page's list pasted into a list item joins the list", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "List.md", epoch: 1, text: "1. one\n2. ", profile: "all", selection: { anchor: 10, head: 10 } });
  await page.locator(".cm-content").focus();
  await pasteHTML(page, "<ul><li>alpha</li><li>beta</li></ul>", "alpha\nbeta");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(flushed?.text).toBe("1. one\n2. alpha\n3. beta");
});
