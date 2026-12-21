import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { expect, type Page } from "@playwright/test";

export const webRoot = join(import.meta.dirname, "..", "..", "App", "Resources", "Web");
export const origin = "https://margin.test";

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/**
 * Loads the built editor page from App/Resources/Web, the same files the app ships, with a
 * fake window.webkit bridge that records every message the page posts to native. Saves are
 * answered from `saveReplies` in order, then with written. With `holdSaves`, no save is answered,
 * like a native write that has not finished. `listNotes` is answered with `noteIds`, and
 * `readClipboard` with `clipboard` after `clipboardDelayMs`. Each
 * `pasteImage` takes the next of `imageReplies` after `imageDelayMs`: a reply object, or a string
 * native refuses with.
 */
export async function openEditorPage(
  page: Page,
  options: { rejectSaves?: boolean; saveReplies?: unknown[]; holdSaves?: boolean; noteIds?: string[]; imageReplies?: unknown[]; imageDelayMs?: number; aiPrepared?: unknown; schemaReply?: unknown; headingReplies?: unknown[]; headingDelayMs?: number; clipboard?: string; clipboardDelayMs?: number; renameNotes?: { id: string; text: string }[]; renameDelayMs?: number; chatList?: unknown; chatOpened?: unknown; chatAdded?: Record<string, unknown>; chatFound?: unknown; peeks?: Record<string, string>; chatSaved?: unknown } = {},
): Promise<void> {
  await page.addInitScript(
    ({ rejectSaves, saveReplies, holdSaves, noteIds, imageReplies, imageDelayMs, aiPrepared, schemaReply, headingReplies, headingDelayMs, clipboard, clipboardDelayMs, renameNotes, renameDelayMs, chatList, chatOpened, chatAdded, chatFound, peeks, chatSaved }) => {
      const sent: unknown[] = [];
      const planned: unknown[] = [];
      const postMessage = (message: { type: string }) => {
        sent.push(message);
        if (message.type === "listNotes") return Promise.resolve({ ids: noteIds });
        // Native names a recorded macro in a sheet (M32.6). Here every macro is kept as Tidy.
        if (message.type === "saveMacro") return Promise.resolve({ name: "Tidy" });
        if (message.type === "readClipboard") return new Promise((resolve) => setTimeout(() => resolve({ text: clipboard }), clipboardDelayMs));
        if (message.type === "aiPrepare") return Promise.resolve(aiPrepared);
        if (message.type === "chatList") return Promise.resolve(chatList);
        if (message.type === "chatOpen") return Promise.resolve(chatOpened);
        if (message.type === "chatSave") return Promise.resolve(chatSaved);
        // A note native reads to show, from `peeks` by id.
        if (message.type === "peekNote") {
          const { id } = message as unknown as { id: string };
          const text = peeks[id];
          return Promise.resolve(text === undefined ? { problem: `Margin could not read ${id}.` } : { text });
        }
        // Native's row for each path `@` picked, from `chatAdded` by path.
        // M50.7: the passages All notes finds for a question.
        if (message.type === "chatFind") return Promise.resolve(chatFound);
        if (message.type === "chatAdd") {
          const { paths } = message as unknown as { paths: string[] };
          return Promise.resolve({ rows: paths.map((path) => chatAdded[path] ?? { path, words: 0, notes: 0, keptOut: 0, problem: "Margin has no such note." }) });
        }
        if (message.type === "renameHeading") {
          const reply = headingReplies.shift() ?? { edits: [] };
          return new Promise((resolve) => setTimeout(() => resolve(reply), headingDelayMs));
        }
        if (message.type === "renameSchemaName") {
          // Native's part of a rename (M22.5): it asks the page's planner over the open note and the notes it read, and answers the open note's share.
          const { id, text, kind, table, from, to } = message as unknown as { id: string; text: string; kind: string; table: string; from: string; to: string };
          const page = window as unknown as { margin: { receive(message: unknown): Promise<{ edits: { id: string; changes: unknown[] }[] }> } };
          return new Promise((resolve) => setTimeout(resolve, renameDelayMs))
            .then(() => page.margin.receive({ type: "planSchemaRename", kind, table, from, to, notes: [{ id, text }, ...renameNotes] }))
            .then((plan) => {
              planned.push(plan);
              return { edits: plan.edits.find((each) => each.id === id)?.changes ?? [] };
            });
        }
        if (message.type === "importSchema") return schemaReply === "hold" ? new Promise(() => {}) : Promise.resolve(schemaReply);
        if (message.type === "pasteImage") {
          const reply = imageReplies.shift();
          return new Promise((resolve, reject) =>
            setTimeout(() => (typeof reply === "string" || reply === undefined ? reject(new Error(reply ?? "no image reply")) : resolve(reply)), imageDelayMs),
          );
        }
        if (message.type !== "save") return Promise.resolve(null);
        if (rejectSaves) return Promise.reject(new Error("unknown field notes"));
        if (holdSaves) return new Promise(() => {});
        return Promise.resolve(saveReplies.shift() ?? { outcome: "written" });
      };
      Object.assign(window, { __sent: sent, __planned: planned, webkit: { messageHandlers: { margin: { postMessage } } } });
    },
    {
      aiPrepared: options.aiPrepared ?? { context: [] },
      schemaReply: options.schemaReply ?? { failure: "No schema reply in this test" },
      rejectSaves: options.rejectSaves ?? false,
      saveReplies: options.saveReplies ?? [],
      holdSaves: options.holdSaves ?? false,
      noteIds: options.noteIds ?? [],
      imageReplies: options.imageReplies ?? [],
      imageDelayMs: options.imageDelayMs ?? 0,
      headingReplies: options.headingReplies ?? [],
      headingDelayMs: options.headingDelayMs ?? 0,
      clipboard: options.clipboard ?? "",
      clipboardDelayMs: options.clipboardDelayMs ?? 0,
      renameNotes: options.renameNotes ?? [],
      renameDelayMs: options.renameDelayMs ?? 0,
      chatList: options.chatList ?? { chats: [] },
      chatOpened: options.chatOpened ?? { turns: [] },
      chatAdded: options.chatAdded ?? {},
      chatFound: options.chatFound ?? { passages: [] },
      peeks: options.peeks ?? {},
      chatSaved: options.chatSaved ?? { title: "Untitled" },
    },
  );
  await page.route(`${origin}/**`, async (route) => {
    const path = normalize(decodeURIComponent(new URL(route.request().url()).pathname)).replace(/^\/+/, "");
    if (path.startsWith("..")) return route.fulfill({ status: 403 });
    try {
      const body = readFileSync(join(webRoot, path || "index.html"));
      await route.fulfill({ status: 200, body, contentType: types[extname(path || "index.html")] ?? "application/octet-stream" });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(`${origin}/index.html`);
}

export function sent(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __sent: unknown[] }).__sent);
}

/**
 * Scrolls the editor to its end until `text` is drawn. openDocument scrolls to the caret in
 * CodeMirror's next measure, which on a busy Mac lands after this scroll and undoes it.
 */
export async function scrollToEnd(page: Page, text: string): Promise<void> {
  await expect(async () => {
    await page.locator(".cm-scroller").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await page.locator(".cm-line", { hasText: text }).first().waitFor({ timeout: 500 });
  }).toPass({ timeout: 15000 });
}

/** Native always sends a dialect and a region, and the bridge refuses settings without them, so a spec may leave them out. */
function withDefaults(message: unknown): unknown {
  const sent = message as { type?: string; settings?: object };
  const region = { locale: "en-US", timeZone: "UTC", decimal: ".", group: "," };
  return sent.type === "setSettings" ? { ...sent, settings: { sqlDialect: "postgresql 17", region, calcNotation: true, focusMode: false, typewriter: false, lineHeight: 1.6, paragraphSpacing: 0, ...sent.settings } } : message;
}

export function receive(page: Page, message: unknown): Promise<unknown> {
  return page.evaluate((m) => (window as unknown as { margin: { receive(m: unknown): unknown } }).margin.receive(m), withDefaults(message));
}
