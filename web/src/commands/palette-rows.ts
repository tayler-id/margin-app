import { chordCaps, type CommandId, type CommandSpec, type Place, type Resolution } from "./keys";
import { groupOrder } from "./table";

export interface PaletteRow {
  id: CommandId;
  title: string;
  owner: CommandSpec["owner"];
  kicker: string;
  /** One keycap per key of the command's first chord. */
  caps: readonly string[];
}

const kickers: readonly (readonly [Place, string])[] = [
  ["panel", "Panel"],
  ["search", "Search field"],
  ["editor", "Editor"],
];

const rank = ({ group }: CommandSpec) => {
  const at = groupOrder.indexOf(group);
  return at < 0 ? groupOrder.length : at;
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The commands the palette offers for `query`, ignoring case and diacritics, by place and then in the sheet's group order. Every word must match. */
export function paletteRows(query: string, commands: readonly CommandSpec[], resolution: Resolution, places: ReadonlySet<Place>): readonly PaletteRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  // A title typed out in full comes first, then a title that starts with what was typed (M19.3).
  const typed = words.join(" ");
  const closeness = ({ title }: CommandSpec) => {
    const folded = fold(title).replace(/…$/, "");
    return typed === "" || folded === typed ? 0 : folded.startsWith(typed) ? 1 : 2;
  };
  const offered = commands.filter(({ id, title, fixed }) => {
    const folded = fold(title);
    return !fixed && id !== "native.showPalette" && id !== "ai.menu" && words.every((word) => folded.includes(word));
  });
  return kickers.flatMap(([place, kicker]) =>
    places.has(place)
      ? offered
          .filter((spec) => spec.place === place)
          .sort((one, other) => closeness(one) - closeness(other) || rank(one) - rank(other))
          .map(({ id, title, owner }) => {
            const [chord] = resolution.keys.get(id) ?? [];
            return { id, title, owner, kicker, caps: chord ? chordCaps(chord) : [] };
          })
      : [],
  );
}
