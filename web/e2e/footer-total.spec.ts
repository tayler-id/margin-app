import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M14.15: the footer's total of the calc scope at the caret, or of the selected lines.
async function openNote(page: Page, text: string, anchor: number, head = anchor): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Trip.md", epoch: 1, text, profile: "all", selection: { anchor, head } });
  await page.locator(".cm-content").focus();
}

const total = (page: Page) => page.locator(".counts-total");
const sheet = (...lines: string[]) => ["---", "calc: true", "---", ...lines].join("\n");
// Soulver's trip example from https://soulver.app/, which shows Total $1,700. Margin writes money with its cents.
const trip = sheet("# Trip Costs", "Airfares $420 × 2 flights", "Hotel $150 × 4 nights", "Meals $65 × 4 days");

test("the footer totals Soulver's trip example while the caret is in it", async ({ page }) => {
  await openNote(page, trip, trip.length);
  await expect(total(page)).toHaveText("Total$1,700.00");
});

test("a selection of two lines totals those two under the Selection label", async ({ page }) => {
  await openNote(page, trip, trip.indexOf("Hotel"), trip.length);
  await expect(total(page)).toHaveText("Selection$860.00");
});

test("declarations and a line read through prev stay out of the total", async ({ page }) => {
  const text = sheet("rent = $1,850", "food = $420", "rent + food", "$100", "prev * 2");
  await openNote(page, text, text.length);
  await expect(total(page)).toHaveText("Total$2,470.00");
});

test("outside a calc scope, or where the answers do not add, the footer shows no total", async ({ page }) => {
  const text = "Plain words 2 + 2\n\n```calc\n5 km\n3 kg\n```\n";
  await openNote(page, text, 3);
  await expect(page.locator(".counts")).toContainText("word");
  await expect(total(page)).toBeHidden();
  // Not drawn at all, so it leaves no gap in the footer and no nameless button for VoiceOver.
  expect(await total(page).evaluate((node) => getComputedStyle(node).display)).toBe("none");
  await openNote(page, text, text.indexOf("3 kg"));
  await expect(page.locator(".cm-answer")).toHaveText(["5 km", "3 kg"]);
  await expect(total(page)).toBeHidden();
});

test("a click on the total copies it and reads Copied for a second", async ({ page }) => {
  await openNote(page, trip, trip.length);
  await total(page).click();
  const copies = ((await sent(page)) as { type: string; text?: string }[]).filter((message) => message.type === "copyText");
  expect(copies).toEqual([{ type: "copyText", text: "$1,700.00" }]);
  await expect(total(page)).toHaveText("TotalCopied");
  await expect(total(page)).toHaveText("Total$1,700.00", { timeout: 2000 });
});
