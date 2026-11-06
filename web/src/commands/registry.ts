import { chordLabel, type CommandId, type CommandSpec, type Resolution, resolveKeys, type UserBindings } from "./keys";
import { editorCommands } from "./table";

let user: UserBindings = { version: 1, bindings: {} };
let current: Resolution | undefined;

/** Every command, in the order the sheet and the palette list them. */
export function allCommands(): readonly CommandSpec[] {
  return editorCommands;
}

export function resolved(): Resolution {
  current ??= resolveKeys(allCommands(), user);
  return current;
}

export function setUserBindings(next: UserBindings): void {
  user = next;
  current = undefined;
}

/** The first key a command really has, as Mac menus write it, or undefined when it has none. */
export function keyLabel(id: string): string | undefined {
  const chord = resolved().keys.get(id as CommandId)?.[0];
  return chord && chordLabel(chord);
}
