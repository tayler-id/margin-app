const player = document.getElementById("walkthrough");
const chapters = Array.from(document.querySelectorAll(".chapters a"), link => ({
  link,
  start: Number(link.querySelector("time").dateTime.slice(2, -1)),
}));

const instruction = document.getElementById("instruction");
const track = player.querySelector("track");

function markChapter() {
  const current = chapters.findLast(chapter => chapter.start <= player.currentTime);
  for (const chapter of chapters) {
    if (chapter === current) chapter.link.setAttribute("aria-current", "step");
    else chapter.link.removeAttribute("aria-current");
  }

  const cues = track.track.cues;
  if (!cues) return;
  const cue = Array.from(cues).findLast(entry => entry.startTime <= player.currentTime);
  if (cue && instruction.textContent !== cue.text) {
    instruction.textContent = cue.text;
    instruction.hidden = false;
  }
}

for (const { link, start } of chapters) {
  link.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || player.error) return;
    event.preventDefault();
    player.currentTime = start;
    player.scrollIntoView({ block: "nearest" });
    player.play().catch(() => player.focus());
  });
}
track.addEventListener("load", markChapter);
track.track.mode = "hidden";
player.addEventListener("timeupdate", markChapter);
player.addEventListener("seeked", markChapter);
markChapter();
