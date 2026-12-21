// @vitest-environment happy-dom
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { restore, sectionAt, sectionLike, snapshotLabel, versionOf } from "./restore-section";
import { editorLanguage } from "./syntax";

const state = (doc: string) => EditorState.create({ doc, extensions: [editorLanguage("all")] });
const note = "# Plan\n\nIntro.\n\n## Light\n\nNow.\n\n### Shade\n\nDim.\n\n## Notes\n\nOne.\n\n## Dark\n\nNight.\n\n## Notes\n\nTwo.\n";

test("the caret's section runs from its heading to the next of its level or above, and counts the headings like it before it", () => {
  const now = state(note);
  const light = sectionAt(now, note.indexOf("Now."));
  expect(light && { ...light, slice: note.slice(light.from, light.to) }).toEqual({ from: note.indexOf("## Light"), to: note.indexOf("## Notes"), level: 2, text: "Light", ordinal: 0, slice: "## Light\n\nNow.\n\n### Shade\n\nDim.\n\n" });
  expect(sectionAt(now, note.indexOf("Two."))).toEqual({ from: note.lastIndexOf("## Notes"), to: note.length, level: 2, text: "Notes", ordinal: 1 });
  expect(sectionAt(now, note.indexOf("Dim."))).toEqual({ from: note.indexOf("### Shade"), to: note.indexOf("## Notes"), level: 3, text: "Shade", ordinal: 0 });
  expect(sectionAt(state("Lead words.\n\n# Later\n"), 2)).toBeNull();
  expect(sectionAt(state("# Plan\n\n##\n\nUnder a heading with no words.\n"), 12)).toBeNull();
});

test("a snapshot's section is the one with the same level and words, the same one of several, or none", () => {
  const now = state(note);
  const second = sectionAt(now, note.indexOf("Two."));
  if (!second) throw new Error("no section");
  const snapshot = "# Plan\n\n## Notes\n\nFirst then.\n\n## Notes\n\nSecond then.\n";
  const found = sectionLike(state(snapshot), second);
  expect(found && snapshot.slice(found.from, found.to)).toBe("## Notes\n\nSecond then.\n");
  expect(sectionLike(state("# Plan\n\n## Notes\n\nOnly.\n"), second)).toBeNull();
  const light = sectionAt(now, note.indexOf("Now."));
  if (!light) throw new Error("no section");
  expect(sectionLike(state("# Plan\n\n### Light\n\nDeeper.\n"), light)).toBeNull();
});

test("a version is missing, the same as now but for the blank lines at its end, or other text", () => {
  const now = state(note);
  const light = sectionAt(now, note.indexOf("Now."));
  if (!light) throw new Error("no section");
  expect(versionOf(now, light, state("# Plan\n\n## Dark\n"))).toEqual({ kind: "missing" });
  expect(versionOf(now, light, state("## Light\n\nNow.\n\n### Shade\n\nDim.\n"))).toEqual({ kind: "same" });
  expect(versionOf(now, light, state("# Plan\n\n## Light\n\nThen.\n\n## Dark\n"))).toEqual({ kind: "differs", text: "## Light\n\nThen.\n\n" });
});

test("a restore puts the version in the section's place in one edit, keeping the blank lines after it", () => {
  const now = state(note);
  const light = sectionAt(now, note.indexOf("Now."));
  if (!light) throw new Error("no section");
  const spec = restore(now, light, "## Light\n\nThen.\n");
  expect(now.update(spec).state.doc.toString()).toBe(note.replace("## Light\n\nNow.\n\n### Shade\n\nDim.\n\n", "## Light\n\nThen.\n\n"));
  expect(spec.selection).toEqual({ anchor: note.indexOf("## Light") });
  expect(spec.userEvent).toBe("input.restore");
});

test("a snapshot's time reads as today, yesterday, or its weekday and date, in 24-hour time", () => {
  const now = new Date(2026, 10, 14, 9, 30);
  expect(snapshotLabel(new Date(2026, 10, 14, 0, 5), now)).toBe("Today 00:05");
  expect(snapshotLabel(new Date(2026, 10, 13, 18, 3), now)).toBe("Yesterday 18:03");
  expect(snapshotLabel(new Date(2026, 10, 11, 9, 15), now)).toBe("Wed 11 Nov 09:15");
  expect(snapshotLabel(new Date(2026, 9, 31, 23, 59), now)).toBe("Sat 31 Oct 23:59");
});
