const preview = document.querySelector("#preview");
const source = document.querySelector("#source");
const toggle = document.querySelector("#toggle");

async function openSample() {
  const response = await fetch("./site/Coast-walk.md");
  if (!response.ok) throw new Error("Sample note unavailable");
  const markdown = await response.text();
  const fence = "```{=html}\n";
  const start = markdown.indexOf(fence);
  const end = markdown.lastIndexOf("\n```");
  if (start < 0 || end < start + fence.length) throw new Error("HTML block missing");

  // The demo and the download use the same block. Only the fixed sample runs in this frame.
  const chart = preview.querySelector("iframe");
  chart.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">` + markdown.slice(start + fence.length, end);
  source.textContent = markdown;
  chart.hidden = false;
  document.querySelector("#fallback").hidden = true;
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    const showSource = source.hidden;
    if (showSource) source.style.setProperty("--preview-height", preview.offsetHeight + "px");
    preview.hidden = showSource;
    source.hidden = !showSource;
    toggle.textContent = showSource ? "Preview" : "Source";
  });
}
openSample().catch(() => {
  document.querySelector("#fallback").textContent = "Download the sample note to try the chart in Margin.";
});

const copy = document.querySelector("#copy");
const command = document.querySelector("#brew");
if (navigator.clipboard) {
  copy.hidden = false;
  copy.setAttribute("aria-live", "polite");
  let reset;
  copy.addEventListener("click", async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(command.textContent);
      copy.textContent = "Copied";
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(command);
      copy.textContent = "Press ⌘C";
    }
    reset = setTimeout(() => { copy.textContent = "Copy"; }, 2500);
  });
}

const shots = [
  ["notes", "A Markdown note with an illustration of the harbour"],
  ["board", "A board with tasks grouped by status"],
  ["budget", "Travel costs and subtotals beside each line of a budget"],
  ["schema", "A SQL diagram connecting customers and orders"],
];
const gallery = document.querySelector("#tour");
const enlarge = document.querySelector("#enlarge");
const original = document.querySelector("#original");
const views = document.querySelectorAll(".views button");
const topics = document.querySelectorAll(".topics > div");
let current = 0;

function selectShot(index) {
  current = (index + shots.length) % shots.length;
  const [name, description] = shots[current];
  const url = "./site/" + name + ".png";
  for (const image of [enlarge.querySelector("img"), original.querySelector("img")]) {
    image.src = url;
    image.alt = description;
  }
  original.href = enlarge.href = url;
  views.forEach((view, i) => view.setAttribute("aria-pressed", String(i === current)));
  topics.forEach((topic, i) => { topic.hidden = i !== current; });
  gallery.querySelector("#position").textContent = (current + 1) + " / " + shots.length;
}

selectShot(0);
document.querySelector(".views").hidden = false;
views.forEach((view, i) => view.addEventListener("click", () => selectShot(i)));
enlarge.addEventListener("click", event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || !gallery.showModal) return;
  event.preventDefault();
  gallery.showModal();
});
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
