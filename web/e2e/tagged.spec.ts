import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.592: native asks the page for a note as the tagged PDF's block list, its styles computed with
// the template's CSS, and nothing of that CSS reaches the page around it.

const note = "---\nlang: en-GB\n---\n# Harbour notes\n\nThe **pier** runs [forty metres](https://example.com).\n\n| Post | Height |\n| --- | --- |\n| North | 3 m |\n\n- Lamps\n- Posts\n";
const css = "h1 { font-family: Georgia; font-size: 30px; color: #123456; margin-bottom: 20px; } body { font-family: Palatino; }";

test("the page answers with the note's blocks, each with the style the template's CSS gives it", async ({ page }) => {
  await openEditorPage(page);
  const before = await page.evaluate(() => ({ children: document.body.children.length, font: getComputedStyle(document.body).fontFamily }));
  const reply = await receive(page, { type: "taggedDocument", id: "Trip/Harbour.md", text: note, css });
  const body = { font: "Palatino", size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23.25, align: "left" };
  // The preview's own `.preview h1` outweighs the template's `h1`, as in the PDF export, so the
  // template's color and font apply and its size and margin do not.
  expect(reply).toEqual({
    title: "Harbour",
    lang: "en-GB",
    blocks: [
      { role: "H1", runs: [{ text: "Harbour notes" }], style: { font: "Georgia", size: 23.565001, weight: 600, italic: false, color: "#123456", lineHeight: 29.456251, before: 0, after: 11.78125, align: "left" } },
      { role: "P", runs: [{ text: "The " }, { text: "pier", bold: true }, { text: " runs " }, { text: "forty metres", link: "https://example.com" }, { text: "." }], style: { ...body, before: 0, after: 12.75 } },
      { role: "Table", rows: [[{ header: true, runs: [{ text: "Post" }] }, { header: true, runs: [{ text: "Height" }] }], [{ header: false, runs: [{ text: "North" }] }, { header: false, runs: [{ text: "3 m" }] }]], style: { ...body, before: 0, after: 12.75 } },
      {
        role: "L",
        ordered: false,
        items: [
          { label: "•", blocks: [{ role: "P", runs: [{ text: "Lamps" }], style: { ...body, before: 0, after: 0 } }] },
          { label: "•", blocks: [{ role: "P", runs: [{ text: "Posts" }], style: { ...body, before: 3, after: 0 } }] },
        ],
        style: { ...body, before: 0, after: 12.75 },
      },
    ],
  });
  // The shadow root that computed the styles is gone, and the template's fonts reached nothing else.
  expect(await page.evaluate(() => ({ children: document.body.children.length, font: getComputedStyle(document.body).fontFamily }))).toEqual(before);
});
