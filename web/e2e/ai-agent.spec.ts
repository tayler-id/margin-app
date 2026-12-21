import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Agents": nothing an agent sends reaches a file without the user's Accept.
const edit = { id: 1, client: "codex", why: "The date moved", path: "Plan.md", base: "Ship in May.\n", digest: "dp", text: "Ship in June.\n" };
const fresh = { id: 2, client: "codex", why: "Keeps the thought", path: "Work/Idea.md", base: "", digest: "", text: "A thought.\n" };

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(() => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; edits?: { id: string }[] }): Promise<unknown> } } } }).webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      return message.type === "aiAcrossApply" ? Promise.resolve({ applied: (message.edits ?? []).map(({ id }) => id), held: [] }) : sent;
    };
  });
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: "Words\n", profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const pill = (page: Page) => page.getByRole("button", { name: /^Review \d+ proposals?$/ });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Agent Proposals" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

test("a folder switch empties the list, which closes a review still open", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [fresh] });
  await pill(page).click();
  await expect(sheet(page)).toBeVisible();
  await receive(page, { type: "agentProposals", list: [] });
  await expect(sheet(page)).toBeHidden();
  await expect(pill(page)).toBeHidden();
  expect(await sent(page, "aiAcrossApply")).toEqual([]);
});

test("the list emptying after Apply leaves its summary on screen", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [fresh] });
  await pill(page).click();
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: /^Apply/ }).click();
  await expect(sheet(page).getByText("Changed 1 note.")).toBeVisible();
  await receive(page, { type: "agentProposals", list: [] });
  await expect(sheet(page).getByText("Changed 1 note.")).toBeVisible();
});

test("with nothing waiting no button shows", async ({ page }) => {
  await open(page);
  await expect(pill(page)).toHaveCount(0);
  await receive(page, { type: "agentProposals", list: [edit] });
  await receive(page, { type: "agentProposals", list: [] });
  await expect(pill(page)).toHaveCount(0);
});

test("a button says how many wait", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit] });
  await expect(pill(page)).toHaveText("Review 1 proposal");
  await receive(page, { type: "agentProposals", list: [edit, fresh] });
  await expect(pill(page)).toHaveText("Review 2 proposals");
});

test("the review names the agent, says why, and shows each change", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit, fresh] });
  await pill(page).click();
  await expect(sheet(page).getByRole("group", { name: "Plan.md" })).toContainText("codex: The date moved");
  await expect(sheet(page).getByRole("group", { name: "Plan.md" })).toContainText("June");
  await expect(sheet(page).getByRole("group", { name: "Work/Idea.md" })).toContainText("New note");
  await expect(sheet(page).getByRole("group", { name: "Work/Idea.md" })).toContainText("A thought.");
  expect(await sent(page, "aiAcrossApply")).toEqual([]);
});

test("the palette reaches the review too", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit] });
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Review Agent Proposals" }).click();
  await expect(sheet(page)).toBeVisible();
});

test("Apply writes what was accepted, and tells native the review is over", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit, fresh] });
  await pill(page).click();
  await sheet(page).getByRole("group", { name: "Plan.md" }).getByRole("button", { name: "Accept change 1" }).click();
  await sheet(page).getByRole("group", { name: "Work/Idea.md" }).getByRole("button", { name: "Reject Note" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  await expect(sheet(page)).toContainText("Changed 1 note.");
  const [apply] = await sent(page, "aiAcrossApply");
  const edits = apply?.edits as { id: string; digest: string; text: string; authorship: { source: { provider: string; model: string } }[] }[];
  expect(edits.map(({ id, digest, text }) => ({ id, digest, text }))).toEqual([{ id: "Plan.md", digest: "dp", text: "Ship in June.\n" }]);
  expect(edits[0]?.authorship[0]?.source).toMatchObject({ provider: "agent", model: "codex" });
  expect(await sent(page, "agentDone")).toEqual([{ type: "agentDone", ids: [1, 2] }]);
});

test("a new note goes out with no digest", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [fresh] });
  await pill(page).click();
  await sheet(page).getByRole("button", { name: "Accept All" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  await expect(sheet(page)).toContainText("Changed 1 note.");
  expect(((await sent(page, "aiAcrossApply"))[0]?.edits as { id: string; digest: string }[]).map(({ id, digest }) => [id, digest])).toEqual([["Work/Idea.md", ""]]);
});

test("Reject All ends the review with nothing written", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit] });
  await pill(page).click();
  await sheet(page).getByRole("button", { name: "Reject All" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await sent(page, "aiAcrossApply")).toEqual([]);
  expect(await sent(page, "agentDone")).toEqual([{ type: "agentDone", ids: [1] }]);
});

test("Cancel keeps the proposals for later", async ({ page }) => {
  await open(page);
  await receive(page, { type: "agentProposals", list: [edit] });
  await pill(page).click();
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(pill(page)).toBeVisible();
  expect(await sent(page, "agentDone")).toEqual([]);
});

test("the button works with AI off, since an agent needs no provider", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setAI", enabled: false });
  await receive(page, { type: "agentProposals", list: [edit] });
  await pill(page).click();
  await expect(sheet(page)).toBeVisible();
});
