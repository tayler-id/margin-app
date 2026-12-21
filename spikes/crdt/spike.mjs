// Throwaway (M31.1). Loads each fixture note into Automerge or Yjs as text, checks the text comes
// back byte for byte, applies concurrent edits from two replicas, merges them, and measures the
// 10 MB note. node --expose-gc spike.mjs automerge|yjs <fixture root>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const [library, root] = process.argv.slice(2);
if (library !== "automerge" && library !== "yjs") throw new Error("name automerge or yjs");

/** Each note a fixture folder holds, by path. */
function notes(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return notes(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

/** The note perf-app opens, made the same way: paragraphs until it passes 10 MB. */
function large() {
  const paragraph = (i) => `## Section ${i}\n\nPlain words in a long note, with *emphasis*, \`code\` and a [link](https://example.com) on line ${i}.\n\n- an item\n- another item\n\n`;
  let text = "";
  for (let i = 0; text.length < 10 * 1024 * 1024; i += 1) text += paragraph(i);
  return text;
}

async function engine() {
  if (library === "automerge") {
    const A = await import("@automerge/automerge");
    return {
      make: (text) => A.from({ text }),
      text: (doc) => doc.text,
      save: (doc) => A.save(doc),
      load: (bytes) => A.load(bytes),
      fork: (doc) => A.clone(doc),
      edit: (doc, at, remove, insert) => A.change(doc, (d) => A.splice(d, ["text"], at, remove, insert)),
      merge: (into, from) => A.merge(into, from),
    };
  }
  const Y = await import("yjs");
  const make = (update) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, update);
    return doc;
  };
  return {
    make: (text) => {
      const doc = new Y.Doc();
      doc.getText("text").insert(0, text);
      return doc;
    },
    text: (doc) => doc.getText("text").toString(),
    save: (doc) => Y.encodeStateAsUpdate(doc),
    load: make,
    fork: (doc) => make(Y.encodeStateAsUpdate(doc)),
    edit: (doc, at, remove, insert) => {
      const text = doc.getText("text");
      doc.transact(() => {
        if (remove > 0) text.delete(at, remove);
        text.insert(at, insert);
      });
      return doc;
    },
    merge: (into, from) => {
      Y.applyUpdate(into, Y.encodeStateAsUpdate(from));
      return into;
    },
  };
}

const E = await engine();

/** Two replicas from one saved state, each edited at once, then each merged with the other. */
function concurrent(text) {
  const base = E.load(E.save(E.make(text)));
  let a = E.fork(base);
  let b = E.fork(base);
  const middle = Math.floor(text.length / 2);
  a = E.edit(a, Math.min(3, text.length), 0, "[A]");
  a = E.edit(a, Math.min(middle, text.length), Math.min(2, Math.max(0, text.length - middle)), "");
  b = E.edit(b, Math.min(7, text.length), 0, "[B]");
  b = E.edit(b, E.text(b).length, 0, "\n[B end]\n");
  const one = E.merge(E.fork(a), b);
  const two = E.merge(E.fork(b), a);
  const merged = E.text(one);
  return { merged, converged: merged === E.text(two), both: merged.includes("[A]") && merged.includes("[B]") && merged.includes("[B end]"), removed: merged.length === text.length + 3 + 3 + 9 - Math.min(2, Math.max(0, text.length - middle)) };
}

const rows = [];
for (const path of notes(root)) {
  const bytes = readFileSync(path);
  const text = bytes.toString("utf8");
  const back = Buffer.from(E.text(E.load(E.save(E.make(text)))), "utf8");
  const edits = concurrent(text);
  rows.push({ note: path.slice(root.length + 1), bytes: bytes.length, same: back.equals(bytes), converged: edits.converged, both: edits.both, removed: edits.removed });
}

// The 10 MB note, measured alone after a collection, as the heap it holds and the time each step takes.
console.error("stage: fixtures done");
const text = large();
global.gc?.();
const heap0 = process.memoryUsage().heapUsed;
const rss0 = process.memoryUsage().rss;
let started = performance.now();
const doc = E.make(text);
const madeMs = performance.now() - started;
console.error("stage: made");
global.gc?.();
const heapMb = (process.memoryUsage().heapUsed - heap0) / 1048576;
const rssMb = (process.memoryUsage().rss - rss0) / 1048576;
started = performance.now();
const saved = E.save(doc);
const saveMs = performance.now() - started;
started = performance.now();
const loaded = E.load(saved);
const loadMs = performance.now() - started;
console.error("stage: saved and loaded");
const same = Buffer.from(E.text(loaded), "utf8").equals(Buffer.from(text, "utf8"));
started = performance.now();
const edits = concurrent(text);
const mergeMs = performance.now() - started;
console.error("stage: merged");
let edited = E.fork(loaded);
// The length is kept here, since reading a 10 MB text back on each edit measures the read, not the edit.
let length = text.length;
let failedAt = null;
let failure = null;
started = performance.now();
for (let i = 0; i < 1000; i += 1) {
  try {
    edited = E.edit(edited, (i * 9973) % length, 0, "x");
  } catch (error) {
    failedAt = i;
    failure = String(error).split("\n")[0];
    break;
  }
  length += 1;
}
const editsMs = performance.now() - started;
const peakRssMb = Math.round(process.memoryUsage().rss / 1048576);
console.error("stage: edited");
const history = failedAt === null ? E.save(edited).length : null;

console.log(JSON.stringify({
  library,
  notes: rows.length,
  allSame: rows.every((row) => row.same),
  allMerged: rows.every((row) => row.converged && row.both && row.removed),
  failures: rows.filter((row) => !(row.same && row.converged && row.both && row.removed)),
  large: { bytes: Buffer.byteLength(text), madeMs: Math.round(madeMs), heapMb: Math.round(heapMb * 10) / 10, rssMb: Math.round(rssMb * 10) / 10, saveMs: Math.round(saveMs), savedBytes: saved.length, loadMs: Math.round(loadMs), same, mergeMs: Math.round(mergeMs), merged: edits.converged && edits.both, thousandEditsMs: Math.round(editsMs), editsFailedAt: failedAt, failure, rssAfterEditsMb: peakRssMb, historyAfter1000Edits: history },
}, null, 1));
