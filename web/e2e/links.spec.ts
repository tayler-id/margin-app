import { test } from "@playwright/test";
import { checkEdits } from "./edit-cases";

test("⌘K on a selection makes a link and puts the caret in the URL slot", async ({ page }) => {
  await checkEdits(page, [
    ["see «docs» now", ["Meta+k", "type:|"], "see [docs](|) now"],
    ["see «docs» now", ["Meta+k", "type:https://example.com"], "see [docs](https://example.com) now"],
    ["a «word »b", ["Meta+k", "type:|"], "a [word](|) b"],
    ["see «docs» now", ["Meta+k", "Meta+z"], "see docs now"],
    ["|", ["Meta+k"], "[|]()"],
  ]);
});

test("⌘K on a selected URL links it with the URL as its text, selected to type over", async ({ page }) => {
  await checkEdits(page, [
    ["see «https://example.com»", ["Meta+k", "type:|"], "see [|](https://example.com)"],
    ["see «https://example.com»", ["Meta+k"], "see [https://example.com](https://example.com)"],
    ["«www.example.com»", ["Meta+k"], "[www.example.com](https://www.example.com)"],
  ]);
});

test("⌘K on a link's text or a whole link takes the link off and keeps the text selected", async ({ page }) => {
  await checkEdits(page, [
    ["see [«docs»](https://example.com) now", ["Meta+k", "type:|"], "see | now"],
    ["see «[docs](https://example.com)» now", ["Meta+k", "type:|"], "see | now"],
    ["see «[docs](https://example.com)» now", ["Meta+k"], "see docs now"],
  ]);
});

test("pasting a URL onto a selection makes a link with the selection as its text", async ({ page }) => {
  await checkEdits(page, [
    ["see «docs» now", ["paste:https://example.com"], "see [docs](https://example.com) now"],
    ["see «docs» now", ["paste:https://example.com/a?b=c#d\n"], "see [docs](https://example.com/a?b=c#d) now"],
    ["see «docs» now", ["paste:www.example.com"], "see [docs](https://www.example.com) now"],
    ["see «docs» now", ["paste:mailto:a@example.com"], "see [docs](mailto:a@example.com) now"],
    ["see «docs» now", ["paste:https://example.com", "type:!"], "see [docs](https://example.com)! now"],
    ["see «docs» now", ["paste:https://example.com", "Meta+z"], "see docs now"],
  ]);
});

test("pasting anything but a lone URL, or pasting with no selection or into code, pastes the text as it is", async ({ page }) => {
  await checkEdits(page, [
    ["see «docs» now", ["paste:https://example.com and more"], "see https://example.com and more now"],
    ["see «docs» now", ["paste:example.com"], "see example.com now"],
    ["see |now", ["paste:https://example.com"], "see https://example.com|now"],
    ["`«code»`", ["paste:https://example.com"], "`https://example.com`"],
    ["```\n«code»\n```", ["paste:https://example.com"], "```\nhttps://example.com\n```"],
  ]);
});
