import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.25: a paragraph that holds only ![[Note]] or ![[Note#Heading]] draws that note in the preview,
// read with peekLink, which this spec answers from notes it keeps in the page.

const notes: Record<string, string> = {
  Plan: "# Plan\n\nIntro words.\n\n## Light\n\nBright words.\n\n## Dark\n\nNight words.\n",
  Nested: "# Nested\n\nOuter words.\n\n![[Plan]]\n",
  Slow: "# Slow\n\nOld words.\n",
};

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const store = { ...given };
    const late: string[] = [];
    Object.assign(window, { __notes: store, __late: late });
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; target?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "peekLink") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      const [name = "", heading] = (message.target ?? "").split("#");
      const id = name === "" ? "Draft.md" : `${name}.md`;
      const body = name === "" || name === "Draft" ? "# Draft\n" : store[name];
      const reply = body === undefined ? { problem: `No note is named ${name}.` } : { id, title: name || "Draft", text: body, ...(heading ? { heading } : {}) };
      const wait = late.indexOf(name);
      if (wait < 0) return Promise.resolve(reply);
      late.splice(wait, 1);
      return new Promise((resolve) => setTimeout(() => resolve(reply), 400));
    };
  }, notes);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setMode", mode: "preview" });
}

const embeds = (page: Page) => page.locator(".preview .note-embed");
const asked = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "peekLink");

test("a lone embed draws its note under an Embedded kicker and the source's name", async ({ page }) => {
  await open(page, "Start here.\n\n![[Plan]]\n\nAfter it.\n");
  await expect(embeds(page)).toHaveCount(1);
  const embed = page.getByRole("group", { name: "Embedded from Plan" });
  await expect(embed.locator(".note-embed-kicker")).toHaveText("Embedded");
  await expect(embed.locator(".note-embed-source")).toHaveText("Plan");
  await expect(embed.locator(".note-embed-body")).toContainText("Intro words.");
  await expect(embed.locator(".note-embed-body")).toContainText("Night words.");
  await expect(page.locator(".preview p", { hasText: "Plan" }).first()).toBeHidden();
  await expect(page.locator(".preview")).toContainText("After it.");
  expect(await asked(page)).toEqual([{ type: "peekLink", wikilink: true, target: "Plan" }]);
});

test("a heading's embed draws only its section, and a click on the source opens the note", async ({ page }) => {
  await open(page, "Start here.\n\n![[Plan#Light]]\n");
  const embed = page.getByRole("group", { name: "Embedded from Plan > Light" });
  await expect(embed.locator(".note-embed-body")).toContainText("Bright words.");
  await expect(embed.locator(".note-embed-body")).not.toContainText("Intro words.");
  await expect(embed.locator(".note-embed-body")).not.toContainText("Night words.");
  await embed.locator(".note-embed-source").click();
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "openWikiLink")).toEqual([{ type: "openWikiLink", target: "Plan#Light", create: false }]);
});

test("an embed among other words stays a link", async ({ page }) => {
  await open(page, "Start here, see ![[Plan]] now.\n");
  await expect(page.locator(".preview a.wikilink.embed")).toHaveText("Plan");
  await page.waitForTimeout(300);
  await expect(embeds(page)).toHaveCount(0);
  expect(await asked(page)).toEqual([]);
});

test("a missing note says why, a note embedding itself says so, and an embed one level down stays a link", async ({ page }) => {
  await open(page, "Start here.\n\n![[Gone]]\n\n![[Draft]]\n\n![[Nested]]\n");
  await expect(embeds(page)).toHaveCount(3);
  await expect(embeds(page).nth(0).locator(".note-embed-problem")).toHaveText("No note is named Gone.");
  await expect(embeds(page).nth(1).locator(".note-embed-problem")).toHaveText("A note cannot embed itself.");
  const nested = embeds(page).nth(2).locator(".note-embed-body");
  await expect(nested).toContainText("Outer words.");
  await expect(nested.locator("a.wikilink.embed")).toHaveText("Plan");
  await expect(nested.locator(".note-embed")).toHaveCount(0);
  // Each render runs the pass again over the blocks it kept, as an edit does.
  await receive(page, { type: "setMode", mode: "split" });
  await receive(page, { type: "setMode", mode: "preview" });
  await page.waitForTimeout(300);
  await expect(embeds(page)).toHaveCount(3);
  await expect(nested.locator(".note-embed")).toHaveCount(0);
  expect(await asked(page)).toHaveLength(3);
});

test("when native says the notes changed, each embed is read again, and a reply a newer read overtook is dropped", async ({ page }) => {
  await open(page, "Start here.\n\n![[Plan#Light]]\n\n![[Slow]]\n");
  await expect(embeds(page).nth(0).locator(".note-embed-body")).toContainText("Bright words.");
  await expect(embeds(page).nth(1).locator(".note-embed-body")).toContainText("Old words.");
  await page.evaluate(() => {
    const store = (window as unknown as { __notes: Record<string, string>; __late: string[] });
    store.__notes.Plan = "# Plan\n\n## Light\n\nBrighter words.\n";
    store.__late.push("Slow");
  });
  await receive(page, { type: "notesChanged" });
  await page.evaluate(() => {
    (window as unknown as { __notes: Record<string, string> }).__notes.Slow = "# Slow\n\nNew words.\n";
  });
  await receive(page, { type: "notesChanged" });
  await expect(embeds(page).nth(0).locator(".note-embed-body")).toContainText("Brighter words.");
  await expect(embeds(page).nth(1).locator(".note-embed-body")).toContainText("New words.");
  await page.waitForTimeout(600);
  await expect(embeds(page).nth(1).locator(".note-embed-body")).toContainText("New words.");
  expect((await asked(page)).map((m) => (m as { target: string }).target)).toEqual(["Plan#Light", "Slow", "Plan#Light", "Slow", "Plan#Light", "Slow"]);
});

test("the block sits on a neutral raised surface with one hairline, never an accent", async ({ page }) => {
  await open(page, "Start here.\n\n![[Plan]]\n");
  await expect(embeds(page)).toHaveCount(1);
  const look = await embeds(page).evaluate((element) => {
    const css = getComputedStyle(element);
    const kicker = element.querySelector(".note-embed-kicker");
    if (!kicker) throw new Error("no kicker");
    return { border: css.borderTopColor, width: css.borderTopWidth, style: css.borderTopStyle, left: css.borderLeftWidth, background: css.backgroundColor, kicker: getComputedStyle(kicker).textTransform };
  });
  const [r, g, b] = look.border.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
  expect(look).toMatchObject({ width: "1px", style: "solid", left: "1px", kicker: "uppercase" });
  expect(look.background).not.toBe("rgba(0, 0, 0, 0)");
});
