import type { CommandId, CommandSpec, KeyChord } from "../commands/keys";

const row = (id: string, title: string, keys: readonly KeyChord[] = []): CommandSpec => ({ id: `ai.${id}` as CommandId, title, place: "editor", owner: "web", group: "AI", defaultKeys: keys });

export const aiMenuId = "ai.menu";

/** The AI rows of the table. They exist only while AI is on (SPEC "AI"). */
export const aiCommands: readonly CommandSpec[] = [
  row("rewrite", "Rewrite"),
  row("shorten", "Shorten"),
  row("expand", "Expand"),
  row("fixGrammar", "Fix Grammar"),
  row("changeTone", "Change Tone…"),
  row("changeReadingLevel", "Change Reading Level…"),
  row("translate", "Translate…"),
  row("menu", "AI Commands", [{ key: "j", mods: ["cmd"] }]),
];

/** What a command asks before it runs. */
export const aiAsks: Readonly<Record<string, string>> = {
  "ai.changeTone": "Which tone?",
  "ai.changeReadingLevel": "Which reading level?",
  "ai.translate": "Into which language?",
};
