import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M34.3: Switch Workspace… lists the workspaces native keeps, the open one checked, and Enter asks
// native to switch. This spec answers for native.

interface Workspace {
  path: string;
  name: string;
  place: string;
  missing: boolean;
  current: boolean;
}

const notes: Workspace = { path: "/Users/someone/Notes", name: "Notes", place: "~/Notes", missing: false, current: true };
const work: Workspace = { path: "/Users/someone/Work", name: "Work", place: "~/Work", missing: false, current: false };
const stick: Workspace = { path: "/Volumes/Stick/Notes", name: "Stick", place: "/Volumes/Stick/Notes", missing: true, current: false };

async function open(page: Page, workspaces: Workspace[], problem: string | null = null): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page, { noteIds: ["Pier.md"] });
  await page.evaluate(
    ({ workspaces, problem }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      const answers: Record<string, () => unknown> = {
        listWorkspaces: () => ({ workspaces }),
        switchWorkspace: () => (problem === null ? {} : { problem }),
      };
      margin.postMessage = (message) => {
        const answer = answers[message.type];
        if (answer === undefined) return previous(message);
        (window as unknown as { __sent: unknown[] }).__sent.push(message);
        return Promise.resolve(answer());
      };
    },
    { workspaces, problem },
  );
  await receive(page, { type: "openDocument", id: "Pier.md", epoch: 1, text: "# Pier\n", profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Switch Workspace…");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Workspaces" });
const switches = async (page: Page) => ((await sent(page)) as { type: string }[]).filter((message) => message.type === "switchWorkspace");

test("Switch Workspace… lists each workspace newest first, the open one checked, and Enter switches to the one before it", async ({ page }) => {
  await open(page, [notes, work, stick]);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["✓Notes~/Notes", "Work~/Work", "StickMissing · /Volumes/Stick/Notes"]);
  await expect(list(page).getByRole("option", { selected: true })).toHaveText("Work~/Work");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await switches(page)).toEqual([{ type: "switchWorkspace", path: "/Users/someone/Work" }]);
});

test("a switch native refuses says why", async ({ page }) => {
  await open(page, [notes, stick], "Margin can't find Stick at /Volumes/Stick/Notes. Connect its drive, or remove it in Settings.");
  await run(page);
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Margin can't find Stick at /Volumes/Stick/Notes. Connect its drive, or remove it in Settings.");
});

test("with one workspace the command says how to add another and lists nothing", async ({ page }) => {
  await open(page, [notes]);
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Margin knows one workspace. Add Workspace… adds another folder.");
  await expect(list(page)).toHaveCount(0);
});
