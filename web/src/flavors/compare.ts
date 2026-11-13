import { setProperty, typed } from "../bases/front-matter-writer";
import { previewBlocks } from "../preview/blocks";
import { type ExtensionName, extensionNames, type ProfileName, profileNames, profiles } from "./names";
import { createMarkdownFor, extensions, profileLabels } from "./profiles";

/** The HTML of each of a note's blocks, by the line the block starts on, counted from 1 and in the note's order. */
export type Blocks = ReadonlyMap<number, string>;

/** Reads a note as a flavor does with a given set of extensions. A test counts the readings by passing its own. */
export type Reader = (text: string, profile: ProfileName, enabled: ReadonlySet<ExtensionName>) => Blocks;

/** The preview's own mark of the line an element came from. Two table rules put it on different elements, and it is nothing a reader sees. */
const sourceLine = / data-source-line="\d+"/g;

/** A block with no line of its own, such as the notes under a note's footnotes, is left out: what it holds is drawn from blocks that have one. */
export const readBlocks: Reader = (text, profile, enabled) => {
  const blocks = new Map<number, string>();
  for (const { html, line } of previewBlocks(createMarkdownFor(profile, enabled), text)) if (line !== undefined) blocks.set(line + 1, html.replace(sourceLine, ""));
  return blocks;
};

/** The lines where one reading starts a block that the other draws differently, or starts no block at, in the note's order. */
function differing(one: Blocks, other: Blocks): number[] {
  const lines = new Set([...one.keys(), ...other.keys()]);
  return [...lines].filter((line) => one.get(line) !== other.get(line)).sort((a, b) => a - b);
}

function flipped(enabled: ReadonlySet<ExtensionName>, extension: ExtensionName): Set<ExtensionName> {
  const next = new Set(enabled);
  if (!next.delete(extension)) next.add(extension);
  return next;
}

/** One feature the two flavors differ in that this note uses. `gained` is whether the other flavor is the one that reads it. */
export interface FlavorChange {
  extension: ExtensionName;
  gained: boolean;
  places: number;
  line: number;
}

export interface Comparison {
  /** How many of the note's blocks the other flavor draws differently, and the line of the first. */
  places: number;
  line: number | undefined;
  changes: FlavorChange[];
  /** The places no one feature accounts for. */
  other: { places: number; line: number } | null;
}

/** A note longer than this is not compared: naming the features takes a reading, and sometimes two, for each one the flavors differ in. */
export const longest = 100_000;

/**
 * What flavor `to` reads differently in a note that is read as `from` (M24.9). The places are the
 * blocks either reading starts that the other draws differently. A place is put down to a feature when the
 * flavor that has the feature draws the block another way without it. A place that leaves
 * unexplained is one two features each read alone, as callouts and GitHub alerts do, so taking
 * either away changes nothing. For those, a feature is named when the flavor that lacks it draws
 * the block another way with it.
 */
export function compareFlavors(text: string, from: ProfileName, to: ProfileName, read: Reader = readBlocks): Comparison {
  const mine = new Set(profiles[from]);
  const theirs = new Set(profiles[to]);
  const here = read(text, from, mine);
  const there = read(text, to, theirs);
  const places = differing(here, there);
  if (places.length === 0) return { places: 0, line: undefined, changes: [], other: null };
  /** The places that move when the flavor that has the feature, or the one that lacks it, is read with it the other way. */
  const moved = (extension: ExtensionName, inTheOneThatHasIt: boolean): number[] => {
    const lines = new Set(mine.has(extension) === inTheOneThatHasIt ? differing(here, read(text, from, flipped(mine, extension))) : differing(there, read(text, to, flipped(theirs, extension))));
    return places.filter((line) => lines.has(line));
  };
  const differ = extensionNames.filter((extension) => mine.has(extension) !== theirs.has(extension));
  const found = new Map<ExtensionName, number[]>(differ.map((extension) => [extension, moved(extension, true)]));
  const explained = new Set([...found.values()].flat());
  const open = places.filter((line) => !explained.has(line));
  if (open.length > 0) {
    for (const extension of differ) {
      const more = moved(extension, false).filter((line) => open.includes(line));
      for (const line of more) explained.add(line);
      found.set(extension, [...(found.get(extension) ?? []), ...more].sort((a, b) => a - b));
    }
  }
  const changes = differ.flatMap((extension): FlavorChange[] => {
    const lines = found.get(extension) ?? [];
    const [line] = lines;
    return line === undefined ? [] : [{ extension, gained: theirs.has(extension), places: lines.length, line }];
  });
  const rest = places.filter((line) => !explained.has(line));
  const [first] = rest;
  return { places: places.length, line: places[0], changes, other: first === undefined ? null : { places: rest.length, line: first } };
}

/** A row of the Compare flavors list. `usable` is whether the note's front matter can name the flavor. */
export interface FlavorRow {
  text: string;
  detail: string;
  to: ProfileName;
  line: number | undefined;
  usable: boolean;
  /** The lines under the row, as `featureLines` gives them. They are worked out when first asked for, and once. */
  features(): string[];
}

/** One row for each flavor the note is not read as, from one reading of the note per flavor. */
export function flavorRows(text: string, from: ProfileName, read: Reader = readBlocks): FlavorRow[] {
  if (text.length > longest) return [];
  const here = read(text, from, new Set(profiles[from]));
  // TOML front matter is left for the source, and a flavor is named in front matter.
  const writable = setProperty(text, "flavor", typed(from)) !== null;
  return profileNames
    .filter((to) => to !== from)
    .map((to) => {
      const places = differing(here, read(text, to, new Set(profiles[to])));
      const [line] = places;
      let detail = `Reads this note as ${profileLabels[from]} does.`;
      if (line !== undefined) detail = places.length === 1 ? `1 place in this note reads differently. It is on line ${line}.` : `${places.length} places in this note read differently. The first is on line ${line}.`;
      let lines: string[] | undefined;
      const features = (): string[] => (lines ??= line === undefined ? [] : featureLines(text, from, to, read));
      // CommonMark shows front matter as text, so the line that names it would show in the note.
      return { text: profileLabels[to], detail, to, line, usable: writable && profiles[to].includes("frontMatter"), features };
    });
}

/** The lines under a flavor's row: each feature behind its places, then the places no feature accounts for. */
export function featureLines(text: string, from: ProfileName, to: ProfileName, read: Reader = readBlocks): string[] {
  const { changes, other } = compareFlavors(text, from, to, read);
  const where = (places: number, line: number): string => (places === 1 ? `1 place, on line ${line}` : `${places} places, from line ${line}`);
  const reads = (gained: boolean): string => (gained ? `${profileLabels[to]} reads it and ${profileLabels[from]} does not.` : `${profileLabels[to]} does not read it.`);
  return [
    ...changes.map(({ extension, gained, places, line }) => `${extensions[extension].label}: ${where(places, line)}. ${reads(gained)}`),
    ...(other ? [`Other differences: ${where(other.places, other.line)}.`] : []),
  ];
}
