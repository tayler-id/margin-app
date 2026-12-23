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
const screen = document.querySelector("#screen");
const topics = document.querySelectorAll(".topics details");
topics.forEach((topic, index) => {
  topic.addEventListener("toggle", () => {
    if (!topic.open) return;
    for (const other of topics) if (other !== topic) other.open = false;
    const [name, alt] = shots[index];
    screen.src = "./site/" + name + ".png";
    screen.alt = alt;
  });
});
