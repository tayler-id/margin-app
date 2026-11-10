import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M16.2: the footer says how many other notes link to the open one, a click lists them, and
// Enter opens one.

const cafe = "Journal/Café.md";
const two = [
  { id: "Plan.md", title: "Plan", folder: "" },
  { id: "Projects/Trip.md", title: "Trip", folder: "Projects" },
];

async function open(page: Page, id = cafe): Promise<void> {
  await receive(page, { type: "openDocument", id, epoch: 1, text: "# Café\n", profile: "all" });
}

const button = (page: Page) => page.locator(".counts-backlinks");
const rows = (page: Page) => page.locator(".backlinks-list [role=option]");
const opened = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "openNote");

test("the footer says how many notes link here, a click lists them, and Enter opens the chosen one", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await expect(button(page)).toBeHidden();
  await receive(page, { type: "backlinks", id: cafe, notes: two });
  await expect(button(page)).toHaveText("2 notes link here");
  await button(page).click();
  await expect(rows(page)).toHaveText(["Plan", "TripProjects"]);
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  expect(await opened(page)).toEqual([{ type: "openNote", id: "Projects/Trip.md" }]);
  await expect(page.locator(".backlinks-list")).toHaveCount(0);
});

test("one note reads in the singular, a click on a row opens it, and Esc closes the list", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: cafe, notes: two.slice(0, 1) });
  await expect(button(page)).toHaveText("1 note links here");
  await button(page).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".backlinks-list")).toHaveCount(0);
  await button(page).click();
  await rows(page).first().click();
  expect(await opened(page)).toEqual([{ type: "openNote", id: "Plan.md" }]);
});

test("backlinks for another note are ignored, an empty list hides the button, and opening another note clears it", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: "Other.md", notes: two });
  await expect(button(page)).toBeHidden();
  await receive(page, { type: "backlinks", id: cafe, notes: two });
  await expect(button(page)).toBeVisible();
  await receive(page, { type: "backlinks", id: cafe, notes: [] });
  await expect(button(page)).toBeHidden();
  await receive(page, { type: "backlinks", id: cafe, notes: two });
  await open(page, "Other.md");
  await expect(button(page)).toBeHidden();
});
