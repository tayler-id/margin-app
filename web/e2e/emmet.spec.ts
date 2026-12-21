import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M39.7 in the built page: Tab after an Emmet abbreviation in an html or css block expands it, Tab
// then steps its empty places, one undo brings the abbreviation back, and Tab anywhere else does
// what it did before.

const fence = (language: string, inside: string): string => "```" + language + "\n" + inside;

/** Opens `text` with the caret at its end and gives a reader of the note's text. */
async function openNote(page: Page, text: string): Promise<() => Promise<string>> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Emmet.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const list = "<ul>\n  <li>one</li>\n  <li>two</li>\n  <li>three</li>\n</ul>";

test("Tab expands ul>li*3 in an html block, and Tab steps from item to item", async ({ page }) => {
  const read = await openNote(page, fence("html", ""));
  await page.keyboard.type("ul>li*3");
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("html", "<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>"));
  for (const item of ["one", "two", "three"]) {
    await page.keyboard.type(item);
    await page.keyboard.press("Tab");
  }
  expect(await read()).toBe(fence("html", list));
  // Past the last item the caret is at the end, and the next Tab is typed.
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("html", `${list}\t`));
});

test("Tab expands a[href=#] with the caret inside the link, and m10 and df in a css block", async ({ page }) => {
  const read = await openNote(page, fence("html", ""));
  await page.keyboard.type("a[href=#]");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Home");
  expect(await read()).toBe(fence("html", '<a href="#">Home</a>'));

  const css = await openNote(page, fence("css", ".card {\n  "));
  await page.keyboard.type("m10");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.type("df");
  await page.keyboard.press("Tab");
  expect(await css()).toBe(fence("css", ".card {\n  margin: 10px;\n  display: flex;"));
});

test("one undo brings the abbreviation back as typed, and Tab expands it again", async ({ page }) => {
  const read = await openNote(page, fence("html", ""));
  await page.keyboard.type("div.card>h2+p");
  await page.keyboard.press("Tab");
  const card = '<div class="card">\n  <h2></h2>\n  <p></p>\n</div>';
  expect(await read()).toBe(fence("html", card));
  await page.keyboard.press("Meta+z");
  expect(await read()).toBe(fence("html", "div.card>h2+p"));
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("html", card));
});

test("Tab in prose, a sql block and a calc block does what it did, and in an html block with no abbreviation it types a tab", async ({ page }) => {
  const prose = await openNote(page, "- a\n- ul>li*3");
  await page.keyboard.press("Tab");
  expect(await prose()).toBe("- a\n  - ul>li*3");
  for (const [language, typed] of [["sql", "ul>li*3"], ["calc", "df"], ["html", "<div>"]] as const) {
    const read = await openNote(page, fence(language, typed));
    await page.keyboard.press("Tab");
    expect(await read(), language).toBe(fence(language, `${typed}\t`));
  }
});
