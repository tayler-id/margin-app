import { textSystemChords } from "./text-system";

export type Mod = "cmd" | "shift" | "alt" | "ctrl" | "fn";

export interface KeyChord {
  readonly key: string;
  readonly mods: readonly Mod[];
}

export type CommandId = string & { readonly brand: "CommandId" };
export type Place = "panel" | "search" | "editor";

export interface CommandSpec {
  readonly id: CommandId;
  /** What the palette and the sheet show. */
  readonly title: string;
  readonly place: Place;
  /** Who runs it. Native commands run through their menu item. */
  readonly owner: "native" | "web";
  /** The ⌘/ sheet's group. */
  readonly group: string;
  readonly defaultKeys: readonly KeyChord[];
  /** How the sheet writes a mouse action or a typed trigger, which has no chord. */
  readonly gesture?: string;
  /** Acts on where the caret is, so it shows on the sheet only and keeps its keys. */
  readonly fixed?: true;
}

export interface UserBindings {
  readonly version: 1;
  /** Null unbinds a command. */
  readonly bindings: Readonly<Record<string, readonly KeyChord[] | null>>;
}

export interface Resolution {
  /** `place:chord` to the command that chord runs there. */
  readonly bound: ReadonlyMap<string, CommandId>;
  /** The chords each command really has, after every rule below. */
  readonly keys: ReadonlyMap<CommandId, readonly KeyChord[]>;
  readonly conflicts: readonly { readonly chord: KeyChord; readonly ids: readonly CommandId[] }[];
  /** Editor commands on a chord macOS's text system binds. The text system keeps the chord. */
  readonly textSystem: readonly { readonly chord: KeyChord; readonly id: CommandId }[];
}

const modOrder: readonly Mod[] = ["ctrl", "alt", "shift", "cmd", "fn"];
const glyphs: Readonly<Record<Exclude<Mod, "fn">, string>> = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" };
const cmNames: Readonly<Record<Exclude<Mod, "fn">, string>> = { ctrl: "Ctrl", cmd: "Mod", alt: "Alt", shift: "Shift" };
const keyNames: Readonly<Record<string, string>> = {
  Enter: "↩",
  Backspace: "⌫",
  Escape: "Esc",
  Tab: "Tab",
  " ": "Space",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

const oneCase = (key: string) => (key.length === 1 ? key.toLowerCase() : key);

/** One spelling per chord, whatever order its modifiers came in. */
export function chordName({ key, mods }: KeyChord): string {
  return [...modOrder.filter((mod) => mods.includes(mod)), oneCase(key)].join("+");
}

/** The keys as Mac menus write them, modifiers in the order ⌃⌥⇧⌘. */
export function chordLabel({ key, mods }: KeyChord): string {
  const written = (["ctrl", "alt", "shift", "cmd"] as const).filter((mod) => mods.includes(mod)).map((mod) => glyphs[mod]);
  return `${mods.includes("fn") ? "fn " : ""}${written.join("")}${keyNames[key] ?? key.toUpperCase()}`;
}

/** One keycap per key, as the palette and the panel's keycaps draw a chord. */
export function chordCaps({ key, mods }: KeyChord): readonly string[] {
  const written = (["ctrl", "alt", "shift", "cmd"] as const).filter((mod) => mods.includes(mod)).map((mod) => glyphs[mod]);
  return [...(mods.includes("fn") ? ["fn"] : []), ...written, keyNames[key] ?? key.toUpperCase()];
}

/** The name CodeMirror's keymap binds. */
export function cmKey({ key, mods }: KeyChord): string {
  const names = (["ctrl", "cmd", "alt", "shift"] as const).filter((mod) => mods.includes(mod)).map((mod) => cmNames[mod]);
  return [...names, oneCase(key)].join("-");
}

interface Claim {
  spec: CommandSpec;
  chord: KeyChord;
  custom: boolean;
  row: number;
}

function claimsOf(spec: CommandSpec, row: number, user: UserBindings): Claim[] {
  const custom = !spec.fixed && Object.hasOwn(user.bindings, spec.id);
  const chords = custom ? (user.bindings[spec.id] ?? []) : spec.defaultKeys;
  return chords.map((chord) => ({ spec, chord, custom, row }));
}

/** A menu takes a key before the page sees it, and search and the editor never hold focus together. */
const collide = (one: Place, other: Place) => one === other || one === "panel" || other === "panel";

const rank = ({ spec, custom, row }: Claim) => [spec.place === "panel" ? 0 : 1, custom ? 0 : 1, row] as const;

function better(one: Claim, other: Claim): number {
  const [a, b] = [rank(one), rank(other)];
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The default keys no command holds now. CodeMirror's own keymap sits under the table's, so one of
 * these would fall through to it, and ⇧⌘K there deletes the line. A text system key stays out,
 * since macOS keeps it in the editor whatever the table says.
 */
export function freedChords(specs: readonly CommandSpec[], { bound }: Resolution): readonly KeyChord[] {
  const held = new Set([...bound.keys()].map((slot) => slot.slice(slot.indexOf(":") + 1)));
  const freed = new Map<string, KeyChord>();
  for (const { defaultKeys } of specs) {
    for (const chord of defaultKeys) {
      const name = chordName(chord);
      if (!held.has(name) && !textSystemChords.has(name) && !chord.mods.includes("fn")) freed.set(name, chord);
    }
  }
  return [...freed.values()];
}

/** What each chord does, given the table and the user's bindings. SPEC "Commands" gives the rules. */
export function resolveKeys(specs: readonly CommandSpec[], user: UserBindings): Resolution {
  const claims = specs.flatMap((spec, row) => claimsOf(spec, row, user));
  const lost = (claim: Claim) => claim.spec.place === "editor" && textSystemChords.has(chordName(claim.chord));
  const textSystem = claims.filter(lost).map(({ chord, spec }) => ({ chord, id: spec.id }));

  const byChord = new Map<string, Claim[]>();
  for (const claim of claims.filter((candidate) => !lost(candidate))) {
    const name = chordName(claim.chord);
    byChord.set(name, [...(byChord.get(name) ?? []), claim]);
  }

  const bound = new Map<string, CommandId>();
  const keys = new Map<CommandId, KeyChord[]>(specs.map(({ id }) => [id, []]));
  const conflicts: { chord: KeyChord; ids: CommandId[] }[] = [];
  for (const [name, rivals] of byChord) {
    const taken: Claim[] = [];
    for (const claim of [...rivals].sort(better)) {
      if (taken.some(({ spec }) => spec.id !== claim.spec.id && collide(spec.place, claim.spec.place))) continue;
      taken.push(claim);
      bound.set(`${claim.spec.place}:${name}`, claim.spec.id);
      keys.get(claim.spec.id)?.push(claim.chord);
    }
    const clashing = rivals.filter((claim) => rivals.some(({ spec }) => spec.id !== claim.spec.id && collide(spec.place, claim.spec.place)));
    const [first] = clashing;
    if (first) conflicts.push({ chord: first.chord, ids: [...new Set(clashing.map(({ spec }) => spec.id))] });
  }
  return { bound, keys, conflicts, textSystem };
}
