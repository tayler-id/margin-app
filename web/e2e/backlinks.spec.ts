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
  await receive(page, { type: "backlinks", id: cafe, notes: two, mentions: [] });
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
  await receive(page, { type: "backlinks", id: cafe, notes: two.slice(0, 1), mentions: [] });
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
  await receive(page, { type: "backlinks", id: "Other.md", notes: two, mentions: [] });
  await expect(button(page)).toBeHidden();
  await receive(page, { type: "backlinks", id: cafe, notes: two, mentions: [] });
  await expect(button(page)).toBeVisible();
  await receive(page, { type: "backlinks", id: cafe, notes: [], mentions: [] });
  await expect(button(page)).toBeHidden();
  await receive(page, { type: "backlinks", id: cafe, notes: two, mentions: [] });
  await open(page, "Other.md");
  await expect(button(page)).toBeHidden();
});

// M24.22: the notes that name the open note without a link, under their own kicker.
const draft = [{ id: "Draft.md", title: "Draft", folder: "", count: 2 }, { id: "Work/Log.md", title: "Log", folder: "Work", count: 1 }];
const kicker = (page: Page) => page.locator(".backlinks-list .backlinks-kicker");

test("the button counts the notes that link here and the notes that mention the open note", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: cafe, notes: [], mentions: draft });
  await expect(button(page)).toHaveText("2 notes mention this");
  await receive(page, { type: "backlinks", id: cafe, notes: [], mentions: draft.slice(0, 1) });
  await expect(button(page)).toHaveText("1 note mentions this");
  await receive(page, { type: "backlinks", id: cafe, notes: two, mentions: draft.slice(0, 1) });
  await expect(button(page)).toHaveText("2 notes link here, 1 mentions this");
  await receive(page, { type: "backlinks", id: cafe, notes: two.slice(0, 1), mentions: draft });
  await expect(button(page)).toHaveText("1 note links here, 2 mention this");
});

test("the list shows the linking notes, then the mentions under their kicker with counts, and the keys pass over the kicker", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: cafe, notes: two.slice(0, 1), mentions: draft });
  await button(page).click();
  await expect(rows(page)).toHaveText(["Plan", "Draft2Link", "LogWork1Link"]);
  await expect(kicker(page)).toHaveText("Unlinked mentions");
  const order = await page.locator(".backlinks-list > *").evaluateAll((items) => items.map((item) => item.className || item.getAttribute("role")));
  expect(order).toEqual(["option", "backlinks-kicker", "option", "option"]);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await opened(page)).toEqual([{ type: "openNote", id: "Work/Log.md" }]);
});

test("mentions alone list under the kicker, and a click opens one", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: cafe, notes: [], mentions: draft });
  await expect(button(page)).toBeVisible();
  await button(page).click();
  await expect(kicker(page)).toHaveText("Unlinked mentions");
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  await rows(page).first().click();
  expect(await opened(page)).toEqual([{ type: "openNote", id: "Draft.md" }]);
});

// M24.221: each mention has a Link button that asks native to link that note's mentions.
test("a mention's Link button asks native to link that note's mentions and opens nothing", async ({ page }) => {
  await openEditorPage(page);
  await open(page);
  await receive(page, { type: "backlinks", id: cafe, notes: two.slice(0, 1), mentions: draft });
  await button(page).click();
  const link = page.getByRole("button", { name: "Link the mentions in Log" });
  await expect(link).toHaveText("Link");
  await expect(page.locator(".backlinks-list [role=option]").first().getByRole("button")).toHaveCount(0);
  await link.click();
  const asked = (await sent(page)).filter((m) => (m as { type: string }).type === "linkMentions");
  expect(asked).toEqual([{ type: "linkMentions", id: cafe, epoch: 1, note: "Work/Log.md" }]);
  expect(await opened(page)).toEqual([]);
});
