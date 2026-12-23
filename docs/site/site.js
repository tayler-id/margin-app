import { calculate, expand } from "./expand.js?v=24";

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
const submit = byId("expand");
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

function validateInput() {
  sizeInput();
  const result = expand(language, input.value);
  submit.disabled = "error" in result;
  byId("hint").textContent = result.error ?? examples[language].hint;
}

function selectExample(name) {
  const sample = examples[name];
  language = name;
  for (const button of tabs) button.setAttribute("aria-pressed", String(button.dataset.lang === name));
  byId("reference").href = "https://tayler-id.github.io/margin-releases/#/" + sample.link;
  byId("reference").textContent = sample.label;
  input.value = drafts.get(name) ?? sample.input;
  expanded.replaceChildren();
  byId("done").hidden = true;
  byId("compose").hidden = false;
  validateInput();
}

function insertCode() {
  const result = expand(language, input.value);
  if ("error" in result) return;
  renderCode(expanded, result.text);
  byId("compose").hidden = true;
  byId("done").hidden = false;
  byId("hint").textContent = "Expanded " + language.toUpperCase() + ". Copy this code into your note.";
  byId("edit").focus({ preventScroll: true });
}

for (const button of tabs) button.addEventListener("click", () => selectExample(button.dataset.lang));
submit.hidden = false;
byId("reset").hidden = false;
input.readOnly = false;
input.addEventListener("input", () => {
  drafts.set(language, input.value);
  validateInput();
});
input.addEventListener("keydown", event => {
  if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || submit.disabled) return;
  event.preventDefault();
  insertCode();
});
submit.addEventListener("click", insertCode);
byId("edit").addEventListener("click", () => {
  selectExample(language);
  input.focus();
});
byId("reset").addEventListener("click", () => {
  drafts.delete(language);
  selectExample(language);
});
new ResizeObserver(sizeInput).observe(document.querySelector(".editor .note-top"));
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
enableCopy(byId("copy-output"), () => expanded);

const quantities = Array.from(document.querySelectorAll(".calculations input"));
const answers = document.querySelectorAll(".calculations output");
const presets = document.querySelector(".presets");
const tryMath = byId("try-math");
const math = {
  quote: {
    title: byId("quote-title").textContent,
    lines: quantities.map(field => field.defaultValue),
    labels: quantities.map(field => field.getAttribute("aria-label")),
    action: "Try 30 prints", undo: "Use 24 prints", row: 0, replacement: "prints = 30",
  },
  paper: {
    title: "Paper size",
    lines: ["width = 8 inches", "height = 10 inches", "width in cm", "height in cm"],
    labels: ["Paper width", "Paper height", "Convert width", "Convert height"],
    action: "Try 12 inches", undo: "Use 10 inches", row: 1, replacement: "height = 12 inches",
  },
  costs: {
    title: "Printing costs",
    lines: ["Paper: $18", "Ink: $27", "Shipping: $8", "total"],
    labels: ["Paper cost", "Ink cost", "Shipping cost", "Total costs"],
    action: "Try $12 shipping", undo: "Use $8 shipping", row: 2, replacement: "Shipping: $12",
  },
};
let current = math.quote;
const edits = new Map();
function recalculate() {
  const lines = quantities.map(field => field.value);
  edits.set(current, lines);
  const values = calculate(lines);
  answers.forEach((answer, i) => { answer.value = values[i]; });
  tryMath.textContent = lines[current.row] === current.replacement ? current.undo : current.action;
}
function loadMath(example) {
  current = example;
  const lines = edits.get(example) ?? example.lines;
  for (const button of presets.children) {
    button.setAttribute("aria-pressed", String(math[button.dataset.math] === example));
  }
  byId("quote-title").textContent = example.title;
  quantities.forEach((field, i) => {
    field.value = lines[i];
    field.setAttribute("aria-label", example.labels[i]);
  });
  recalculate();
}
for (const button of presets.children) {
  button.addEventListener("click", () => loadMath(math[button.dataset.math]));
}
tryMath.addEventListener("click", () => {
  const field = quantities[current.row];
  field.value = field.value === current.replacement ? current.lines[current.row] : current.replacement;
  recalculate();
});
presets.hidden = tryMath.hidden = byId("math-hint").hidden = false;
for (const field of quantities) {
  field.readOnly = false;
  field.addEventListener("input", recalculate);
}
byId("reset-math").hidden = false;
byId("reset-math").addEventListener("click", () => {
  edits.delete(current);
  loadMath(current);
});
recalculate();

async function openExample(figure, file) {
  const response = await fetch("./site/" + file + "?v=25");
  if (!response.ok) throw new Error("Sample note unavailable");
  const markdown = await response.text();
  const html = markdown.match(/^```\{=html\}\n([\s\S]*?)\n```$/m);
  if (!html) throw new Error("HTML block missing");

  const frame = figure.querySelector("iframe");
  const source = figure.querySelector("pre");
  const toggle = figure.querySelector("button");
  source.textContent = markdown;
  frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' + html[1];
  frame.hidden = false;
  figure.querySelector(".calculator p").hidden = true;
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    frame.hidden = source.hidden;
    source.hidden = !frame.hidden;
    toggle.textContent = source.hidden ? "Source" : "Preview";
  });
}

for (const [id, file] of [["preview", "Order-total.md"], ["timer", "Darkroom.md"]]) {
  const figure = byId(id);
  openExample(figure, file).catch(() => {
    figure.querySelector(".calculator p").textContent = "Download " + file + " to try it in Margin.";
  });
}

const movie = byId("movie");
const player = movie.querySelector("video");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const previews = document.querySelectorAll(".recording video");

function openFilm(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !movie.showModal) return;
  event.preventDefault();
  const link = event.currentTarget;
  const recording = link.closest("section").querySelector(".recording");
  byId("film-title").textContent = recording.querySelector(".film").getAttribute("aria-label");
  player.setAttribute("aria-describedby", recording.querySelector("video").getAttribute("aria-describedby"));
  previews.forEach(preview => preview.pause());
  player.src = link.href;
  movie.showModal();
  player.play().catch(() => {
    if (player.error && movie.open) location.assign(link.href);
  });
}
document.querySelectorAll(".film, .watch-sql").forEach(link => link.addEventListener("click", openFilm));
movie.addEventListener("click", event => {
  if (event.target === movie) movie.close();
});
movie.addEventListener("close", () => {
  player.pause();
  player.currentTime = 0;
});

const visible = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const video = entry.target;
    if (entry.intersectionRatio < .6) {
      video.pause();
    } else if (!motion.matches && !movie.open && !video.played.length) {
      video.play().catch(() => video.pause());
    }
  }
}, { threshold: .6 });

for (const video of previews) {
  const caption = video.closest("figure").querySelector("figcaption");
  const button = caption.querySelector("button");
  const elapsed = caption.querySelector(".elapsed");
  video.addEventListener("timeupdate", () => {
    elapsed.textContent = "0:" + String(Math.floor(video.currentTime)).padStart(2, "0") + " / ";
  });
  const update = () => {
    const verb = video.ended ? "Replay" : video.paused ? "Play" : "Pause";
    button.textContent = verb;
    button.setAttribute("aria-label", verb + " " + button.dataset.title);
  };
  update();
  button.hidden = false;
  button.addEventListener("click", () => {
    if (video.paused) video.play().catch(() => location.assign(video.src));
    else video.pause();
  });
  for (const event of ["play", "pause", "ended"]) video.addEventListener(event, update);
  visible.observe(video);
}
