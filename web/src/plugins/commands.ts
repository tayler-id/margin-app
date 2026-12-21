import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type { PluginSpec } from "../bridge/protocol";
import type { CommandId, CommandSpec } from "../commands/keys";
import { minimalChange } from "../editor/external";
import type { PluginAnswer, PluginCallKind } from "./host";

/**
 * M32.4: a plugin's commands in the palette and its slash rows in the slash menu. A command sends
 * the selection, or the whole note when nothing is selected, and a slash row sends the line before
 * its slash. The answer goes in as one undo step of its own, and only when the note has not
 * changed while the plugin worked.
 */
export interface PluginRunner {
  call(name: string, kind: PluginCallKind, id: string, text: string): Promise<PluginAnswer>;
  toast(text: string): void;
}

let runner: PluginRunner | undefined;

export function connectPluginRunner(next: PluginRunner): void {
  runner = next;
}

export function pluginCommandSpecs(specs: readonly PluginSpec[]): CommandSpec[] {
  return specs.flatMap(({ name, commands }) =>
    commands.map(({ id, title }): CommandSpec => ({ id: `plugin.${name}.${id}` as CommandId, title: `${title} (${name})`, place: "editor", owner: "web", group: "Plugins", defaultKeys: [] })),
  );
}

/** The plugin and its command that an id names, as pluginCommandSpecs writes it. */
export function pluginCommandOf(id: string): { name: string; id: string } | undefined {
  const match = /^plugin\.([a-z0-9][a-z0-9-]*)\.([a-z0-9][a-z0-9-]*)$/.exec(id);
  return match?.[1] && match[2] ? { name: match[1], id: match[2] } : undefined;
}

export function pluginSlashRows(query: string, specs: readonly PluginSpec[]): { name: string; id: string; title: string }[] {
  const wanted = query.toLowerCase();
  return specs.flatMap(({ name, slash }) => slash.filter(({ title }) => title.toLowerCase().includes(wanted)).map(({ id, title }) => ({ name, id, title: `${title} (${name})` })));
}

/** The change an answer makes: in the selection's place, or across the whole note as its least change. */
export function pluginChange(doc: string, from: number, to: number, answer: string): { from: number; to: number; insert: string } | null {
  if (from === to) return minimalChange(doc, answer);
  return answer === doc.slice(from, to) ? null : { from, to, insert: answer };
}

async function answer(view: EditorView, name: string, kind: PluginCallKind, id: string, text: string): Promise<string | undefined> {
  if (!runner) return undefined;
  const before = view.state.doc;
  const reply = await runner.call(name, kind, id, text);
  if ("problem" in reply) {
    runner.toast(reply.problem);
    return undefined;
  }
  if (view.state.doc !== before) {
    runner.toast(`${name} answered after the note changed, so Margin left the note as it was.`);
    return undefined;
  }
  return reply.text;
}

export async function runPluginCommand(view: EditorView, name: string, id: string): Promise<void> {
  if (view.state.readOnly) {
    runner?.toast("This note is read-only, so no plugin can change it.");
    return;
  }
  const doc = view.state.doc.toString();
  const { from, to } = view.state.selection.main;
  const text = await answer(view, name, "command", id, from === to ? doc : doc.slice(from, to));
  const change = text === undefined ? null : pluginChange(doc, from, to, text);
  // Typing on either side would otherwise join the answer's undo step.
  if (change) view.dispatch({ changes: change, userEvent: "input.plugin", annotations: isolateHistory.of("full"), scrollIntoView: true });
}

/** A slash row, chosen with the typed slash and query at from..to, which its answer replaces. */
export async function runPluginSlash(view: EditorView, name: string, id: string, from: number, to: number): Promise<void> {
  if (view.state.readOnly) return;
  const line = view.state.doc.lineAt(from);
  const text = await answer(view, name, "slash", id, view.state.sliceDoc(line.from, from));
  if (text === undefined) return;
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.plugin", annotations: isolateHistory.of("full") });
}
