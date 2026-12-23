# A walk to the lighthouse

Meet at the harbour after breakfast. Take the coastal path and bring the binoculars.

```{=html}
<style>
  body { margin: 0; font: 14px system-ui, sans-serif; color: #243434; }
  .tide { background: #f3f5f3; padding: 16px 20px; border-radius: 12px; }
  header, footer { display: flex; justify-content: space-between; align-items: center; }
  output { font-weight: 600; font-variant-numeric: tabular-nums; }
  footer { color: #536463; font-size: 11px; }
  .plot { position: relative; margin: 12px 0 4px; height: 96px; }
  svg { display: block; width: 100%; height: 100%; }
  .cursor { position: absolute; top: 0; bottom: 0; width: 1px; background: #788986; }
  .cursor::after { content: ""; position: absolute; top: var(--y); left: 50%;
    transform: translate(-50%,-50%); width: 12px; height: 12px;
    background: #117466; border-radius: 50%; box-shadow: 0 0 0 3px white; }
  input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0;
    cursor: ew-resize; opacity: 0; }
  .plot:focus-within { outline: 2px solid #515858; outline-offset: 4px; }
  p { color: #596363; font-size: 12px; margin: 10px 0 0; }
</style>
<div class="tide">
  <header><strong>Tide height</strong><output for="hour"></output></header>
  <div class="plot">
    <svg viewBox="0 0 480 96" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 24H480 M0 48H480 M0 72H480" fill="none" stroke="#d9dfdc" stroke-dasharray="3 4"/>
      <path id="area" fill="#c8d9d6"/>
      <path id="wave" stroke="#3c605d" stroke-width="2" fill="none"/>
    </svg>
    <span class="cursor"></span>
    <input id="hour" type="range" min="0" max="96" value="40" aria-label="Time of day">
  </div>
  <footer><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></footer>
</div>
<p>Drag the chart to change the time. The tide data is fictional.</p>
<script>
  const input = document.querySelector("input");
  const cursor = document.querySelector(".cursor");
  const heights = Array.from({ length: 97 }, (_, i) =>
    2.1 + 1.3 * Math.sin((i - 4) * Math.PI / 25) + 0.28 * Math.cos(i * Math.PI / 48)
  );
  const y = i => 96 - heights[i] * 23;
  const path = heights.map((_, i) => (i ? "L" : "M") + i * 5 + " " + y(i)).join(" ");
  document.querySelector("#area").setAttribute("d", path + " L480 96 L0 96 Z");
  document.querySelector("#wave").setAttribute("d", path);
  const pad = n => String(n).padStart(2, "0");
  function show() {
    const i = Number(input.value);
    const time = pad(Math.floor(i / 4)) + ":" + pad(i % 4 * 15);
    const label = time + "  ·  " + heights[i].toFixed(1) + " m";
    document.querySelector("output").textContent = label;
    input.setAttribute("aria-valuetext", label);
    cursor.style.left = i / 96 * 100 + "%";
    cursor.style.setProperty("--y", y(i) + "px");
  }
  input.addEventListener("input", show);
  show();
</script>
```
