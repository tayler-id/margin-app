import { defaultKeymap, historyKeymap } from "@codemirror/commands";
import type { KeyBinding } from "@codemirror/view";

/**
 * CodeMirror's keys that belong to native instead. Esc closes native's sheets, ⌘/ opens the View menu's
 * shortcut sheet, not comment toggling, and ⌘[ and ⌘] go back and forward, not indent, since Tab
 * and ⇧Tab indent a list (M16.5).
 */
const nativeKeys: ReadonlySet<string> = new Set(["Escape", "Mod-/", "Mod-[", "Mod-]"]);

/** CodeMirror's own editing and history keys, below Margin's registry keymap. */
export const builtinKeys: readonly KeyBinding[] = [...defaultKeymap.filter((binding) => !nativeKeys.has(binding.key ?? "")), ...historyKeymap];
