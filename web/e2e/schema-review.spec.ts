import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M23.5: Review lists what the review rules find in the note, over the editor, by group. Enter
// goes to a finding, Explain opens its rule's words and example under it, Copy Check sends its
// query to the clipboard, and the list follows the note as it is edited.

const fence = (text: string, lang = "sql"): string => "```" + lang + "\n" + text + "\n```\n";
const shop =
  "# Shop\n\n" +
  fence("CREATE TABLE users (id bigint PRIMARY KEY, email text UNIQUE);\nCREATE TABLE logs (user_id bigint REFERENCES users (id));\nSELECT * FROM users LIMIT 5;") +
  "\n" +
  fence('[{ "Plan": { "Node Type": "Sort", "Sort Space Type": "Disk", "Sort Space Used": 9000 } }]', "json");

async function review(page: Page, text: string): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
}

const list = (page: Page) => page.getByRole("listbox", { name: "Review" });
const rows = (page: Page) => list(page).getByRole("option");
/** Each row as the lines it shows: its group's kicker when it leads the group, its text, its detail. */
const shown = (page: Page) =>
  rows(page).evaluateAll((items) =>
    items.map((item) =>
      [...item.children]
        .filter((child) => !child.classList.contains("cm-review-below"))
        // The mark is an element of its own in heavier type, and is read here with two blanks after it.
        .map((child) => [...child.childNodes].map((node) => (node instanceof HTMLElement && node.classList.contains("cm-list-lead") ? `${node.textContent ?? ""}  ` : (node.textContent ?? ""))).join("")),
    ),
  );
const actions = (page: Page) => page.locator(".cm-list-actions button");
const toast = (page: Page) => page.locator(".toast");
const copied = async (page: Page): Promise<string[]> => ((await sent(page)) as { type: string; text?: string }[]).filter(({ type }) => type === "copyText").map(({ text }) => text ?? "");

test("Review lists the note's findings by group, each with its mark, its evidence and its line", async ({ page }) => {
  await review(page, shop);
  expect(await shown(page)).toEqual([
    ["Keys", "i Note  users.email is unique and can be null", "Structural · line 4"],
    ["! Warning  logs has no primary key", "Structural · line 5"],
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred · line 5"],
    ["Queries", "i Note  SELECT * takes every column of users, and any added later", "Inferred · line 6"],
    ["i Note  LIMIT with no ORDER BY takes whichever rows come first", "Inferred · line 6"],
    ["Plans", "! Warning  Sort did not fit in memory and wrote 9,000 kB to disk", "Observed · line 10"],
  ]);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  // The severity leads in heavier type, and nothing about it is a color.
  const lead = rows(page).nth(1).locator(".cm-list-lead");
  await expect(lead).toHaveText("! Warning");
  expect(await lead.evaluate((node) => [getComputedStyle(node).fontWeight, getComputedStyle(node).color === getComputedStyle(node.parentElement ?? node).color])).toEqual(["600", true]);
  // A finding takes two lines, so the list has room for more of them than a list of headings has.
  expect(await list(page).evaluate((node) => getComputedStyle(node).maxHeight)).toBe("210px");
  // A group keeps its kicker when the filter takes the group's first row away.
  await page.keyboard.type("logs");
  expect(await shown(page)).toEqual([
    ["Keys", "! Warning  logs has no primary key", "Structural · line 5"],
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred · line 5"],
  ]);
  await page.keyboard.type("zzz");
  await expect(page.locator(".cm-outline-empty")).toHaveText("No matching findings");
});

test("Enter puts the selection on the finding and closes the list, and Esc closes it with the caret where it was", async ({ page }) => {
  await review(page, shop);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("REFERENCES users (id)");
  await expect(page.locator(".cm-content")).toBeFocused();
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("REFERENCES users (id)");
  // The command itself closes the list when it is open, and gives the editor the focus back.
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(rows(page)).toHaveCount(6);
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Explain opens the rule's words and its example under the chosen row, by its key or its button, and closes the same way", async ({ page }) => {
  await review(page, shop);
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Dismiss ⌘D"]);
  await page.keyboard.press("Alt+Enter");
  const explained = page.locator(".cm-review-explain");
  await expect(explained).toHaveCount(1);
  await expect(explained.locator("p")).toHaveText(
    "PostgreSQL takes two nulls for two different values, so a unique column that can be null takes any number of rows with no value. If every row must have one, add NOT NULL. If a row may have none and only one row may be like that, PostgreSQL 15 and later take UNIQUE NULLS NOT DISTINCT, which refuses the second. If many rows with no value are what you mean, nothing needs to change.",
  );
  await expect(explained.locator("pre")).toHaveText("CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text UNIQUE\n);");
  // It is the chosen row's, so it moves with the choice.
  await page.keyboard.press("ArrowDown");
  await expect(explained).toHaveCount(1);
  await expect(explained.locator("p")).toContainText("Without a primary key nothing says which columns tell two rows apart");
  await expect(rows(page).nth(1).locator(".cm-review-explain")).toHaveCount(1);
  await page.keyboard.press("Alt+Enter");
  await expect(explained).toHaveCount(0);
  await actions(page).filter({ hasText: "Explain" }).click();
  await expect(explained).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  // A plan's example is json.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(explained.locator("pre")).toContainText('"Sort Space Type": "Disk"');
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Copy Check sends the finding's query to the clipboard, and a finding with no query has no such button", async ({ page }) => {
  await review(page, shop);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Apply Fix ⌘↩", "Dismiss ⌘D"]);
  await page.keyboard.press("Shift+Meta+c");
  const query =
    "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'logs'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);";
  expect(await copied(page)).toEqual([query]);
  await expect(toast(page)).toHaveText("Copied the check query.");
  await actions(page).filter({ hasText: "Copy Check" }).click();
  expect(await copied(page)).toEqual([query, query]);
  // A rule over queries has none.
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Apply Fix ⌘↩", "Dismiss ⌘D"]);
  await page.keyboard.press("Shift+Meta+c");
  expect(await copied(page)).toHaveLength(2);
  await expect(list(page)).toHaveCount(1);
});

test("the list follows the note: an edit that settles a finding takes its row away, and one that makes a finding adds it", async ({ page }) => {
  const small = fence("CREATE TABLE logs (id bigint);");
  await review(page, small);
  expect(await shown(page)).toEqual([["Keys", "! Warning  logs has no primary key", "Structural · line 2"]]);
  // The key goes in from the editor while the list stays open.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(" PRIMARY KEY, email text UNIQUE");
  await expect.poll(() => shown(page)).toEqual([["Keys", "i Note  logs.email is unique and can be null", "Structural · line 2"]]);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => shown(page)).toEqual([["Keys", "! Warning  logs has no primary key", "Structural · line 2"]]);
});

test("a note with nothing to raise says so, and the folder's naming is judged for what its file states", async ({ page }) => {
  const named = fence("CREATE TABLE users (id bigint, CONSTRAINT users_pkey PRIMARY KEY (id));");
  await review(page, named);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
  await expect(rows(page)).toHaveCount(0);
  await expect(actions(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await receive(page, { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "pk_{table}"}}' });
  await receive(page, { type: "runCommand", name: "schema.review" });
  expect(await shown(page)).toEqual([["Names", "i Note  users_pkey would be pk_users by this folder's naming", "Structural · line 2"]]);
  // A file that states no names leaves none to break.
  await page.keyboard.press("Escape");
  await receive(page, { type: "schemaConfig", text: '{"version": 1}' });
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
});

test("a note's sizes raise a finding from the list too, and the palette lists Review SQL", async ({ page }) => {
  const sized = "---\nworkload:\n  logs: 5000000\n---\n" + fence("CREATE TABLE users (id bigint PRIMARY KEY);\nCREATE TABLE logs (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));");
  await review(page, sized);
  expect(await shown(page)).toEqual([["Indexes", "! Warning  logs.user_id references users and has no index, and this note expects 5,000,000 rows in logs", "Inferred · line 7"]]);
  await page.keyboard.press("Escape");
  await receive(page, { type: "showPalette" });
  await page.keyboard.type("review");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title").filter({ hasText: /^Review SQL$/ })).toHaveCount(1);
});

// M23.6: Apply Fix and Dismiss, on the chosen row.

/** The note as the editor holds it: what a flush answers, or the text last known when nothing changed since. */
function reader(page: Page, opened: string): () => Promise<string> {
  let last = opened;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const fixShown = (page: Page) => page.locator(".cm-review-fix").evaluateAll((boxes) => boxes.map((box) => [...box.children].map((child) => child.textContent ?? "")));

test("Apply Fix shows what it will change under the chosen row, makes it as one step that \u2318Z takes back, and the list goes on without the finding", async ({ page }) => {
  const logs = "CREATE TABLE logs (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));";
  const query = "SELECT id FROM users WHERE id = NULL;";
  const note = fence(`CREATE TABLE users (id bigint PRIMARY KEY);\n${logs}\n${query}`);
  await review(page, note);
  const text = reader(page, note);
  expect(await shown(page)).toEqual([
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred \u00b7 line 3"],
    ["Queries", "! Warning  = NULL is never true, so this finds no row", "Inferred \u00b7 line 4"],
  ]);
  // The chosen row's fix, as the lines it touches before and after.
  expect(await fixShown(page)).toEqual([["Before", logs, "After", `${logs}\nCREATE INDEX idx_logs_user_id ON logs (user_id);`]]);
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9", "Copy Check \u21e7\u2318C", "Apply Fix \u2318\u21a9", "Dismiss \u2318D"]);
  await page.keyboard.press("Meta+Enter");
  const indexed = note.replace(logs, `${logs}\nCREATE INDEX idx_logs_user_id ON logs (user_id);`);
  expect(await text()).toBe(indexed);
  // The list stays open on what is left, with the filter still holding the keys.
  expect(await shown(page)).toEqual([["Queries", "! Warning  = NULL is never true, so this finds no row", "Inferred \u00b7 line 5"]]);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  expect(await fixShown(page)).toEqual([["Before", query, "After", "SELECT id FROM users WHERE id IS NULL;"]]);
  await actions(page).filter({ hasText: "Apply Fix" }).click();
  expect(await text()).toBe(indexed.replace(query, "SELECT id FROM users WHERE id IS NULL;"));
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
  // Each fix was one step.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(indexed);
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
});

test("a finding with no fix shows none and has no Apply Fix, and its key does nothing", async ({ page }) => {
  const note = fence("CREATE TABLE logs (at timestamptz);");
  await review(page, note);
  expect(await shown(page)).toEqual([["Keys", "! Warning  logs has no primary key", "Structural \u00b7 line 2"]]);
  await expect(page.locator(".cm-review-fix")).toHaveCount(0);
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9", "Copy Check \u21e7\u2318C", "Dismiss \u2318D"]);
  await page.keyboard.press("Meta+Enter");
  await expect(rows(page)).toHaveCount(1);
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Dismiss asks why, writes the rule and the reason above the statement, and the finding stays gone when the note is opened again", async ({ page }) => {
  const note = "# Log\n\n" + fence("CREATE TABLE logs (\n  at timestamptz\n);");
  await review(page, note);
  const text = reader(page, note);
  await page.keyboard.press("Meta+d");
  const why = page.getByRole("textbox", { name: "Why is this finding fine here?" });
  await expect(why).toBeFocused();
  // Esc drops the question, changes nothing, and gives the list its keys back.
  await page.keyboard.press("Escape");
  await expect(why).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  expect(await receive(page, { type: "flush" })).toBeNull();
  await actions(page).filter({ hasText: "Dismiss" }).click();
  await page.keyboard.type("rows are only ever added");
  await page.keyboard.press("Enter");
  const dismissedNote = note.replace("CREATE TABLE logs (", "-- margin-review: ignore no-primary-key [logs has no primary key] rows are only ever added\nCREATE TABLE logs (");
  expect(await text()).toBe(dismissedNote);
  await expect(rows(page)).toHaveCount(0);
  // The list says that something is not shown, and why.
  await expect(page.locator(".cm-outline-empty")).toHaveText("1 finding is dismissed by a comment in this note.");
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  // It is in the note's text, so it holds when the list is closed and the note is opened again.
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 2, text: dismissedNote, profile: "all" });
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(page.locator(".cm-outline-empty")).toHaveText("1 finding is dismissed by a comment in this note.");
  await expect(rows(page)).toHaveCount(0);
});

test("a dismissal is one step that \u2318Z takes back, and a finding in a plan has no Dismiss", async ({ page }) => {
  const note = fence("CREATE TABLE logs (at timestamptz);") + "\n" + fence('[{ "Plan": { "Node Type": "Sort", "Sort Space Type": "Disk" } }]', "json");
  await review(page, note);
  const text = reader(page, note);
  await page.keyboard.press("Meta+d");
  await page.keyboard.type("append only");
  await page.keyboard.press("Enter");
  expect(await text()).toBe(note.replace("CREATE TABLE logs", "-- margin-review: ignore no-primary-key [logs has no primary key] append only\nCREATE TABLE logs"));
  expect(await shown(page)).toEqual([["Plans", "! Warning  Sort did not fit in memory and wrote its rows to disk", "Observed \u00b7 line 7"]]);
  // A SQL comment has no place in json, so a plan's finding cannot be dismissed.
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9"]);
  await page.keyboard.press("Meta+d");
  await expect(page.getByRole("textbox", { name: "Why is this finding fine here?" })).toHaveCount(0);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
  await expect(rows(page)).toHaveCount(2);
});

// M23.7: with AI on, Explain adds a model's words under the rule's, and Propose Fix opens M25's
// proposal. With AI off both are gone and nothing is sent.

const logsTable = "CREATE TABLE logs (\n  user_id bigint REFERENCES users (id)\n);";
const aiNote = fence(`CREATE TABLE users (id bigint PRIMARY KEY);\n${logsTable}`);
const noKey =
  "logs has no primary key. Without a primary key nothing says which columns tell two rows apart, so two rows can be alike in every column, and then one cannot be changed or removed without the other. Another table can reference this one only through a unique constraint. Once the table is in a publication, PostgreSQL refuses its updates and deletes until it has a key or a replica identity. Give the table a key, such as a column that counts up or a uuid, when no column of its own is unique and never changes.";
const runs = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "aiRun");
const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function reviewWith(page: Page, text: string, ai: boolean): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  if (ai) await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
}

// M23.7: a model writes Markdown, and the answer shows it as the preview would, sanitized.
test("the model's Markdown in Review's AI answer is drawn, bold as bold and a fenced block as code", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  await receive(page, { type: "aiText", run: 1, text: "Add a **key**:\n\n```sql\nALTER TABLE logs ADD id bigint;\n```\n" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  const answer = page.locator(".cm-review-ai");
  await expect(answer.locator("strong")).toHaveText("key");
  await expect(answer.locator("pre code")).toHaveText("ALTER TABLE logs ADD id bigint;\n");
  await expect(answer).not.toContainText("**");
});

test("with AI on, Explain sends the finding and its statement, and shows the model's words under the rule's, marked as AI", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  const explained = page.locator(".cm-review-explain");
  await expect(explained.locator("p").first()).toContainText("Without a primary key nothing says which columns tell two rows apart");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explainFinding", scope: "selection", text: logsTable, detail: noKey }]);
  const answer = page.locator(".cm-review-ai");
  await expect(answer).toHaveCount(0);
  // The run's own box sits under the statement while it waits, and says what the model is doing.
  await expect(proposal(page)).toContainText("Explaining this finding");
  await receive(page, { type: "aiText", run: 1, text: "A log is read by time, " });
  await receive(page, { type: "aiText", run: 1, text: "but one bad row still needs a way to be named." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(answer).toHaveCount(1);
  expect(await answer.evaluate((box) => [...box.children].map((child) => child.textContent ?? ""))).toEqual(["AI", "A log is read by time, but one bad row still needs a way to be named."]);
  // The answer is the row's part of the list, and the run's own box in the note is gone.
  await expect(proposal(page)).toHaveCount(0);
  await expect(rows(page).first().locator(".cm-review-ai")).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  // Another finding was not asked about, and going back to the first does not ask again.
  await page.keyboard.press("ArrowDown");
  await expect(answer).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(answer).toHaveCount(1);
  await page.keyboard.press("Alt+Enter");
  await page.keyboard.press("Alt+Enter");
  await expect(answer).toHaveCount(1);
  expect(await runs(page)).toHaveLength(1);
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Propose Fix sends the finding and its statement and opens a proposal over the statement, and the note changes only when it is accepted", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  const text = reader(page, aiNote);
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9", "Copy Check \u21e7\u2318C", "Dismiss \u2318D", "Propose Fix \u21e7\u2318\u21a9"]);
  await page.keyboard.press("Shift+Meta+Enter");
  await expect(list(page)).toHaveCount(0);
  await expect(proposal(page)).toBeVisible();
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.proposeFix", scope: "selection", text: logsTable, detail: noKey }]);
  const fixed = "CREATE TABLE logs (\n  id bigint PRIMARY KEY,\n  user_id bigint REFERENCES users (id)\n);";
  await receive(page, { type: "aiText", run: 1, text: fixed });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  expect(await text()).toBe(aiNote);
  // The list gave the keys back to the note, so the proposal's own key accepts it.
  await expect(proposal(page).getByRole("button", { name: "Accept All" })).toBeVisible();
  await page.keyboard.press("Meta+Enter");
  expect(await text()).toBe(aiNote.replace(logsTable, fixed));
});

test("with AI off, Explain shows the rule's words alone, there is no Propose Fix, and nothing is sent", async ({ page }) => {
  await reviewWith(page, aiNote, false);
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9", "Copy Check \u21e7\u2318C", "Dismiss \u2318D"]);
  await page.keyboard.press("Alt+Enter");
  await expect(page.locator(".cm-review-explain p").first()).toContainText("Without a primary key nothing says which columns tell two rows apart");
  await page.keyboard.press("Shift+Meta+Enter");
  await expect(rows(page)).toHaveCount(2);
  await expect(proposal(page)).toHaveCount(0);
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("a finding in a plan has no Propose Fix, since there is no statement to rewrite", async ({ page }) => {
  await reviewWith(page, fence('[{ "Plan": { "Node Type": "Sort", "Sort Space Type": "Disk" } }]', "json"), true);
  await expect(actions(page)).toHaveText(["Explain \u2325\u21a9"]);
});

const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };

test("Review picked the statement and not the user, so Claude gets it only after Send, for Explain and for Propose Fix", async ({ page }) => {
  await reviewWith(page, aiNote, false);
  await receive(page, { type: "setAI", enabled: true, claude });
  await page.keyboard.press("Alt+Enter");
  await expect(proposal(page)).toContainText("Before this leaves your Mac");
  // The finding goes with the statement, so the question names it and counts its words too.
  const words = 10 + noKey.split(/\s+/).filter(Boolean).length;
  await expect(proposal(page)).toContainText(`Claude gets this selection and the finding, ${words} words, an estimated cost of`);
  expect(await runs(page)).toEqual([]);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explainFinding", scope: "selection", text: logsTable, detail: noKey }]);
  await receive(page, { type: "aiText", run: 1, text: "A log still needs a key." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(page.locator(".cm-review-ai p")).toHaveText("A log still needs a key.");
  await expect(proposal(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Propose Fix" }).click();
  await expect(proposal(page)).toContainText(`Claude gets this selection and the finding, ${words} words, an estimated cost of`);
  expect(await runs(page)).toHaveLength(1);
  await proposal(page).getByRole("button", { name: "Cancel" }).click();
  await expect(proposal(page)).toHaveCount(0);
  expect(await runs(page)).toHaveLength(1);
});

test("a finding names what its statement holds, so a statement with protected text in it is never explained or rewritten by a model", async ({ page }) => {
  const guarded = fence("CREATE TABLE users (id bigint PRIMARY KEY);\nCREATE TABLE logs (\n  -- <!-- margin:protect -->\n  user_id bigint REFERENCES users (id)\n  -- <!-- /margin:protect -->\n);");
  await reviewWith(page, guarded, true);
  await expect(rows(page).first()).toContainText("logs has no primary key");
  await page.keyboard.press("Alt+Enter");
  await expect(proposal(page)).toContainText("This text is protected, so it stays out of AI.");
  await expect(page.locator(".cm-review-explain p").first()).toContainText("Without a primary key");
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await page.getByRole("button", { name: "Propose Fix" }).click();
  await expect(list(page)).toHaveCount(0);
  await expect(proposal(page)).toContainText("This text is protected, so it stays out of AI.");
  expect(await runs(page)).toEqual([]);
});

test("a model that gives no answer leaves the rule's words alone and says so, and Explain asks again the next time it opens", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  await receive(page, { type: "aiText", run: 1, text: "  \n" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(toast(page)).toHaveText("The model gave no answer.");
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await expect(proposal(page)).toHaveCount(0);
  await page.keyboard.press("Alt+Enter");
  await page.keyboard.press("Alt+Enter");
  await expect.poll(async () => (await runs(page)).length).toBe(2);
});

test("a run that fails says why in its own box, and Review shows nothing a model did not say", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  await receive(page, { type: "aiText", run: 1, text: "A log" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "failed", reason: "The model stopped answering." } });
  await expect(proposal(page)).toContainText("The model stopped answering.");
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await expect(page.locator(".cm-review-explain p").first()).toContainText("Without a primary key");
});

test("an edit moves what a model was asked about, so its answer goes, and the next Explain asks again", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  await receive(page, { type: "aiText", run: 1, text: "A log still needs a key." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(page.locator(".cm-review-ai")).toHaveCount(1);
  // The words go in after the statement, so the finding is where it was, and its answer still goes.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("Notes");
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await expect(page.locator(".cm-review-explain")).toHaveCount(1);
  await page.getByRole("button", { name: "Explain" }).click();
  await page.getByRole("button", { name: "Explain" }).click();
  await expect.poll(async () => (await runs(page)).length).toBe(2);
});

test("Explain brings the statement into view, so the run's box and Claude's question are never off the page, and the answer is scrolled to when it comes", async ({ page }) => {
  const far = "# Logs\n\n" + Array.from({ length: 80 }, (_, at) => `Line ${at + 1} of what the app writes.\n`).join("\n") + "\n" + aiNote;
  await reviewWith(page, far, true);
  await page.keyboard.press("Alt+Enter");
  await expect(proposal(page)).toBeInViewport();
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await receive(page, { type: "aiText", run: 1, text: "A bad row still has to be named to be removed. Without a key, deleting one of two alike rows deletes both." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  // The rule's words and its example fill the list, and the model's words come after them.
  await expect(page.locator(".cm-review-ai p")).toBeInViewport({ ratio: 0.9 });
});

test("a read-only note is reviewed and never changed: Explain and Copy Check are there, and nothing that edits it or sends it is", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text: aiNote, profile: "all", readOnly: "This file is locked." });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await receive(page, { type: "runCommand", name: "schema.review" });
  const text = reader(page, aiNote);
  await expect(rows(page)).toHaveCount(2);
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C"]);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toContainText("logs.user_id references users and has no index");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C"]);
  for (const key of ["Meta+Enter", "Meta+d", "Shift+Meta+Enter"]) await page.keyboard.press(key);
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  expect(await text()).toBe(aiNote);
  await page.keyboard.press("Alt+Enter");
  await expect(page.locator(".cm-review-explain p").first()).toContainText("PostgreSQL");
  await expect(proposal(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("an answer that comes after the note changed is about text that is gone, so it is left out and a toast says so", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  await page.keyboard.press("Alt+Enter");
  await expect(proposal(page)).toContainText("Explaining this finding");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Notes\n");
  await receive(page, { type: "aiText", run: 1, text: "A log still needs a key." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(toast(page)).toHaveText("The note changed meanwhile, so the answer was left out. Run Explain again.");
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
  await expect(page.locator(".cm-review-explain")).toHaveCount(1);
  await expect(proposal(page)).toHaveCount(0);
});

test("⇧⌘↩ on a finding that has a fix of its own proposes one and applies nothing", async ({ page }) => {
  await reviewWith(page, aiNote, true);
  const text = reader(page, aiNote);
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Apply Fix ⌘↩", "Dismiss ⌘D", "Propose Fix ⇧⌘↩"]);
  await page.keyboard.press("Shift+Meta+Enter");
  await expect(proposal(page)).toBeVisible();
  expect((await runs(page)).map((run) => (run as { command: string }).command)).toEqual(["ai.proposeFix"]);
  expect(await text()).toBe(aiNote);
});

// M23.F1, from the critic's review of M23.

const cascadeWords =
  "One DELETE on the first table removes rows in every table down the chain, in one transaction, with nothing in the statement to say so. A long chain makes a small delete slow and a wrong one hard to see until the rows are gone. Break the chain where the rows have a life of their own: ON DELETE RESTRICT makes the caller remove them first, and SET NULL keeps them.";

test("a finding's title can name a table of another statement, so in a note that protects any passage only the rule's own words go with the statement", async ({ page }) => {
  const open = "CREATE TABLE a (id int PRIMARY KEY);";
  const kept = "CREATE TABLE b (id int PRIMARY KEY, a int REFERENCES a (id) ON DELETE CASCADE);\nCREATE TABLE c (id int PRIMARY KEY, b int REFERENCES b (id) ON DELETE CASCADE);\nCREATE TABLE d (id int PRIMARY KEY, c int REFERENCES c (id) ON DELETE CASCADE);";
  await reviewWith(page, fence(open) + "<!-- margin:protect -->\n" + fence(kept) + "<!-- /margin:protect -->\n", true);
  await page.getByRole("combobox", { name: "Filter findings" }).fill("cascades");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("A delete from a cascades through b and c to d");
  await page.keyboard.press("Alt+Enter");
  // b, c and d are in the protected block, and the statement that goes holds none of them.
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explainFinding", scope: "selection", text: open, detail: cascadeWords }]);
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await page.getByRole("button", { name: "Propose Fix" }).click();
  await expect.poll(async () => (await runs(page)).at(-1)).toEqual({ type: "aiRun", run: 2, command: "ai.proposeFix", scope: "selection", text: open, detail: cascadeWords });
});

test("the statement goes by its place, so a click between Explain and the send changes nothing of what is sent", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  // Native's answer about the folder's AI rules is held back, as a slow disk would hold it.
  await page.evaluate(() => {
    const scope = window as unknown as { __release?: () => void; webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } };
    const margin = scope.webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      if (message.type !== "aiPrepare") return sent;
      return new Promise((answer) => {
        scope.__release = () => answer(sent);
      });
    };
  });
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text: "# Shop\n\nSome words here.\n\n" + aiNote, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
  await page.keyboard.press("Alt+Enter");
  await page.locator(".cm-line", { hasText: "Some words here." }).click();
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explainFinding", scope: "selection", text: logsTable, detail: noKey }]);
  // An edit in that time moves the statement, so the next run's place is no longer its own and nothing goes.
  await page.getByRole("combobox", { name: "Filter findings" }).focus();
  await page.keyboard.press("Alt+Enter");
  await page.keyboard.press("Alt+Enter");
  await page.locator(".cm-line", { hasText: "Some words here." }).click();
  await page.keyboard.type("More. ");
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await page.waitForTimeout(400);
  expect(await runs(page)).toHaveLength(1);
});

test("the open list follows the folder's naming when its file changes, with no edit to the note", async ({ page }) => {
  await review(page, fence("CREATE TABLE users (id bigint, CONSTRAINT users_pkey PRIMARY KEY (id));"));
  await expect(rows(page)).toHaveCount(0);
  await receive(page, { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "pk_{table}"}}' });
  await expect.poll(() => shown(page)).toEqual([["Names", "i Note  users_pkey would be pk_users by this folder's naming", "Structural · line 2"]]);
  await receive(page, { type: "schemaConfig", text: '{"version": 1}' });
  await expect(rows(page)).toHaveCount(0);
});

// M23-P3.8: two statements read as one for want of a semicolon raised nothing, and the list said only that.
test("a statement that runs into the next is named by its line where the list would say only that nothing was raised", async ({ page }) => {
  await review(page, fence("CREATE TABLE p (id int PRIMARY KEY)\nCREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id));"));
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note. The statement on line 2 runs into the next for want of a semicolon, so Review read the two as one.");
});
