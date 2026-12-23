import { expand } from "./expand.js";

const byId = id => document.getElementById(id);
const emmetGuide = "code-blocks/expand-html-and-css-abbreviations";
const examples = {
  sql: {
    input: byId("abbr").defaultValue,
    hint: "Change users to accounts, then press Tab to expand the SQL.",
    link: "schema-blocks/write-a-table-in-one-line", label: "SQL shortcuts",
  },
  html: {
    input: "ul>li*3",
    hint: "Change 3 to the number of list items you want, then press Tab.",
    link: emmetGuide, label: "HTML with Emmet",
  },
  css: {
    input: "m10",
    hint: "Try m10 for a margin or p10-20 for padding, then press Tab.",
    link: emmetGuide, label: "CSS with Emmet",
  },
};
const tabs = document.querySelectorAll("[data-lang]");
const input = byId("abbr");
const output = byId("expansion");
const expanded = byId("expanded");
const drafts = new Map();
let language = "sql";

function sizeInput() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}

function renderCode(element, text) {
  const keywords = /\b(CREATE|TABLE|INDEX|UNIQUE|PRIMARY|KEY|FOREIGN|REFERENCES|CONSTRAINT|NOT|NULL|DEFAULT|ON)\b/g;
  element.replaceChildren();
  for (const [index, part] of text.split(keywords).entries()) {
    if (index % 2) {
      const word = document.createElement("b");
      word.textContent = part;
      element.append(word);
    } else {
      element.append(part);
    }
  }
}

function previewExpansion() {
  sizeInput();
  const result = expand(language, input.value);
  const failed = "error" in result;
  byId("language").textContent = failed ? "Cannot expand yet" : language.toUpperCase();
  byId("expand").disabled = failed;
  byId("copy-output").disabled = failed;
  renderCode(output, failed ? result.error : result.text);
}

function selectExample(name) {
  const sample = examples[name];
  language = name;
  for (const button of tabs) button.setAttribute("aria-pressed", String(button.dataset.lang === name));
  byId("reference").href = "https://tayler-id.github.io/margin-releases/#/" + sample.link;
  byId("reference").textContent = sample.label;
  input.value = drafts.get(name) ?? sample.input;
  byId("hint").textContent = sample.hint;
  byId("done").hidden = true;
  byId("compose").hidden = false;
  previewExpansion();
}

function insertCode() {
  if (byId("expand").disabled) return;
  renderCode(expanded, output.textContent);
  byId("compose").hidden = true;
  byId("done").hidden = false;
  byId("hint").textContent = "Expanded " + language.toUpperCase() + ". Copy this code into your note.";
  byId("edit").focus({ preventScroll: true });
}

for (const button of tabs) button.addEventListener("click", () => selectExample(button.dataset.lang));
for (const link of document.querySelectorAll('a[href="#demo"]')) {
  link.addEventListener("click", () => selectExample("html"));
}
byId("expand").hidden = false;
byId("reset").hidden = false;
input.readOnly = false;
input.addEventListener("input", () => {
  drafts.set(language, input.value);
  previewExpansion();
});
input.addEventListener("keydown", event => {
  if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || byId("expand").disabled) return;
  event.preventDefault();
  insertCode();
});
byId("expand").addEventListener("click", insertCode);
byId("edit").addEventListener("click", () => {
  selectExample(language);
  input.focus();
});
byId("reset").addEventListener("click", () => {
  drafts.delete(language);
  selectExample(language);
});
new ResizeObserver(sizeInput).observe(document.querySelector(".note-top"));
selectExample(language);

function enableCopy(button, target) {
  if (!navigator.clipboard) return;
  const status = button.nextElementSibling;
  let reset;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const source = target();
    try {
      await navigator.clipboard.writeText(source.textContent);
      status.textContent = "Copied";
    } catch {
      source.scrollIntoView({ block: "nearest" });
      window.getSelection().selectAllChildren(source);
      status.textContent = "Press ⌘C";
    }
    clearTimeout(reset);
    reset = setTimeout(() => { status.textContent = ""; }, 1800);
  });
}
enableCopy(byId("copy"), () => byId("brew"));
enableCopy(byId("copy-output"), () => byId("done").hidden ? output : expanded);

async function openSample(section, filename, toggle) {
  const response = await fetch("./site/" + filename);
  if (!response.ok) throw new Error("Sample note unavailable");
  const markdown = await response.text();
  const html = markdown.match(/^```\{=html\}\n([\s\S]*?)\n```$/m);
  if (!html) throw new Error("HTML block missing");

  const frame = section.querySelector("iframe");
  const source = section.querySelector("pre");
  source.textContent = markdown;
  // Only the two bundled examples run here. The abbreviation editor renders text.
  frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' + html[1];
  frame.hidden = false;
  section.querySelector("img, #fallback").hidden = true;
  toggle.hidden = false;
  const label = toggle.textContent;
  toggle.addEventListener("click", () => {
    frame.hidden = source.hidden;
    source.hidden = !frame.hidden;
    toggle.textContent = source.hidden ? label : "Preview";
  });
}

openSample(byId("plot"), "Plotter.md", byId("plot-source")).catch(() => {
  byId("plot").querySelector("figcaption").firstChild.textContent = "Download the plotter to try it in Margin. ";
});
openSample(byId("preview"), "Order-total.md", byId("toggle")).catch(() => {
  byId("fallback").textContent = "Download the sample note to try the calculator in Margin.";
});

const shots = [
  ["query.png", "Run a query and insert its results as a Markdown table or copy them as CSV."],
  ["schema.png", "Follow a foreign key from an order to its customer in the relationship diagram."],
  ["review.png", "Review SQL suggests an index for a foreign key and shows the statement before you apply it."],
  ["board.png", "Group notes by status and drag a card to change its status on disk."],
  ["budget.png", "Calculate costs, subtotals and conversions in a Markdown note."],
  ["plotter-split.jpg", "Plotter.md in Margin. Split view shows the Markdown source and the live HTML block side by side."],
];
const gallery = document.querySelector("#tour");
const enlarge = document.querySelector("#enlarge");
const original = document.querySelector("#original");
const views = document.querySelectorAll(".views button");
let current = 0;

function selectShot(index) {
  current = (index + shots.length) % shots.length;
  const [name, description] = shots[current];
  const url = "./site/" + name;
  for (const image of [enlarge.querySelector("img"), original.querySelector("img")]) {
    image.src = url;
    image.alt = description;
  }
  original.href = enlarge.href = url;
  views.forEach((view, i) => view.setAttribute("aria-pressed", String(i === current)));
  byId("description").textContent = description;
  gallery.querySelector("#position").textContent = (current + 1) + " / " + shots.length;
}

selectShot(0);
document.querySelector(".views").hidden = false;
views.forEach((view, i) => view.addEventListener("click", () => selectShot(i)));
function showGallery(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || !gallery.showModal) return;
  event.preventDefault();
  if (event.currentTarget === byId("see-app")) {
    const previous = current;
    selectShot(shots.length - 1);
    gallery.addEventListener("close", () => selectShot(previous), { once: true });
  }
  gallery.showModal();
}
enlarge.addEventListener("click", showGallery);
byId("see-app").addEventListener("click", showGallery);
gallery.querySelector("#previous").addEventListener("click", () => selectShot(current - 1));
gallery.querySelector("#next").addEventListener("click", () => selectShot(current + 1));
gallery.querySelector("#close").addEventListener("click", () => gallery.close());
gallery.addEventListener("click", event => {
  if (event.target === gallery) gallery.close();
});
gallery.addEventListener("keydown", event => {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    selectShot(current + (event.key === "ArrowLeft" ? -1 : 1));
  }
});

const watch = document.querySelector("#watch");
const movie = document.querySelector("#movie");
const video = movie.querySelector("video");
watch.addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || !movie.showModal) return;
  event.preventDefault();
  movie.showModal();
  if (!video.src) video.src = watch.href;
  video.play().catch(() => {
    // Keep native controls available if the browser requires another tap to play.
    if (video.error && movie.open) location.assign(watch.href);
  });
});
movie.addEventListener("click", event => {
  if (event.target === movie) movie.close();
});
movie.addEventListener("close", () => {
  video.pause();
  video.currentTime = 0;
});
