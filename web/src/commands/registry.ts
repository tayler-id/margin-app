import type { KeyChordRow, NativeCommand, PluginSpec, ResolvedKeys, SavedCommandRow } from "../bridge/protocol";
import { chordLabel, type CommandId, type CommandSpec, type KeyChord, type Resolution, resolveKeys, type UserBindings } from "./keys";
import { aiCommands } from "../ai/commands";
import { builtinTemplates } from "../templates/builtin";
import { pluginCommandSpecs } from "../plugins/commands";
import { calcCommands, databaseCommands, editorCommands, groupOrder, macroCommands, noteCommands, schemaCommands, structureCommands, tableCommandSpecs } from "./table";
import { macroCommandSpecs, type Macro } from "../editor/macros";

let native: readonly CommandSpec[] = [];
let aiOn = false;
let saved: readonly SavedCommandRow[] = [];
let plugins: readonly PluginSpec[] = [];
let macros: readonly Macro[] = [];
let templates: readonly string[] = builtinTemplates.map(({ name }) => name);
let user: UserBindings = { version: 1, bindings: {} };
let current: Resolution | undefined;

/** Every command, in the order the sheet and the palette list them. */
export function allCommands(): readonly CommandSpec[] {
  const yours = saved.map(({ id, title }): CommandSpec => ({ id: id as CommandId, title, place: "editor", owner: "web", group: "AI", defaultKeys: [] }));
  const fromTemplates = templates.map((name): CommandSpec => ({ id: (templatePrefix + name) as CommandId, title: `New ${name}`, place: "editor", owner: "web", group: "Templates", defaultKeys: [] }));
  return [...native, ...editorCommands, ...noteCommands, ...fromTemplates, ...databaseCommands, ...schemaCommands, ...calcCommands, ...structureCommands, ...tableCommandSpecs, ...pluginCommandSpecs(plugins), ...macroCommands, ...macroCommandSpecs(macros), ...(aiOn ? [...aiCommands, ...yours] : [])];
}

export function resolved(): Resolution {
  current ??= resolveKeys(allCommands(), user);
  return current;
}

/** The folder's macros, each a palette row under Macros (M32.6). */
export function setMacros(list: readonly Macro[]): void {
  macros = list;
  current = undefined;
}

export function macroList(): readonly Macro[] {
  return macros;
}

/** The plugins that are on, whose commands join the table under Plugins (M32.4). */
export function setPluginCommands(list: readonly PluginSpec[]): void {
  plugins = list;
  current = undefined;
}

/** Native's rows, which arrive when the page says ready and again after a reload. */
export function setNativeCommands(list: readonly NativeCommand[]): void {
  native = list.map(({ id, title, place, group, defaultKeys, fixed }) => ({ id: id as CommandId, title, place, owner: "native", group, defaultKeys, ...(fixed ? { fixed } : {}) }));
  current = undefined;
}

const templatePrefix = "template.new.";

/** The templates the page holds, built-in and the folder's. Each is a command that starts a new note from it (M18.4). */
export function setTemplateNames(names: readonly string[]): void {
  templates = names;
  current = undefined;
}

/** The template a command id names, among those the page holds. */
export function templateOf(id: string): string | undefined {
  return id.startsWith(templatePrefix) ? templates.find((name) => name === id.slice(templatePrefix.length)) : undefined;
}

/** The notes folder's saved commands, which change with the folder and its files. */
export function setSavedCommands(list: readonly SavedCommandRow[]): void {
  saved = list;
  current = undefined;
}

/** Why a saved command cannot run. */
export const savedProblem = (id: string) => saved.find((row) => row.id === id)?.problem;

/** AI's rows join the table only while AI is on, so Off shows none and binds no key. */
export function setAIEnabled(on: boolean): void {
  aiOn = on;
  current = undefined;
}

export function aiEnabled(): boolean {
  return aiOn;
}

export function setUserBindings(next: UserBindings): void {
  user = next;
  current = undefined;
}

const row = ({ key, mods }: KeyChord): KeyChordRow => ({ key, mods: [...mods] });

const groupRank = ({ group }: CommandSpec) => {
  const at = groupOrder.indexOf(group);
  return at < 0 ? groupOrder.length : at;
};

/** What native needs after bindings change: every command's real keys, and what went wrong. */
export function resolvedKeys(): ResolvedKeys {
  const { keys, conflicts, textSystem } = resolved();
  return {
    commands: allCommands()
      .filter(({ gesture }) => !gesture)
      .sort((one, other) => groupRank(one) - groupRank(other))
      .map(({ id, title, place, group, defaultKeys, fixed }) => ({ id, title, place, group, keys: (keys.get(id) ?? []).map(row), defaultKeys: defaultKeys.map(row), ...(fixed ? { fixed } : {}) })),
    conflicts: conflicts.map(({ chord, ids }) => ({ chord: row(chord), ids: [...ids] })),
    textSystem: textSystem.map(({ chord, id }) => ({ chord: row(chord), id })),
  };
}

/** The first key a command really has, as Mac menus write it, or undefined when it has none. */
export function keyLabel(id: string): string | undefined {
  const chord = resolved().keys.get(id as CommandId)?.[0];
  return chord && chordLabel(chord);
}
