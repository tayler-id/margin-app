import { chordLabel, type CommandSpec } from "./keys";
import { allCommands, resolved } from "./registry";

export interface SheetRow {
  group: string;
  action: string;
  keys: string;
}

const headings: readonly string[] = [1, 2, 3, 4, 5, 6].map((level) => `editor.heading${level}`);

function keysOf(spec: CommandSpec): string {
  return spec.gesture ?? (resolved().keys.get(spec.id) ?? []).map(chordLabel).join(" ");
}

const untouched = (spec: CommandSpec) => keysOf(spec) === spec.defaultKeys.map(chordLabel).join(" ");

/** The ⌘/ sheet's rows, in table order. A command with no key has none, and the six heading keys share one while they keep their pattern. */
export function sheetRows(): readonly SheetRow[] {
  const commands = allCommands();
  const merged = commands.filter(({ id }) => headings.includes(id)).every(untouched);
  return commands.flatMap((spec): SheetRow[] => {
    if (merged && spec.id === headings[0]) return [{ group: spec.group, action: "Heading 1 to 6", keys: "⌥⌘1–6" }];
    if (merged && headings.includes(spec.id)) return [];
    const keys = keysOf(spec);
    return keys ? [{ group: spec.group, action: spec.title, keys }] : [];
  });
}
