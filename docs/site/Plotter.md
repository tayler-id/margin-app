# Pen plotter

Move the slider with <kbd>←</kbd> or <kbd>→</kbd> to bend the ribbon. Each of the 96 loops starts at a different angle.

```{=html}
<style>
  body { margin: 0; font: 500 0.9375rem system-ui, sans-serif; }
  canvas { display: block; width: 100%; }
  label { display: flex; align-items: center; justify-content: center; gap: 1em; margin: 0.35em 0; }
  input { width: 48%; min-height: 2.75em; accent-color: #2042dc; cursor: ew-resize; }
  output { min-width: 4ch; font-variant-numeric: tabular-nums; }
</style>
<canvas width="1680" height="1250" role="img" aria-label="A ribbon made of 96 blue loops"></canvas>
<label>Bend <input type="range" min="0" max="100" value="68"><output></output></label>
<script>
  const slider = document.querySelector("input");
  const pen = document.querySelector("canvas").getContext("2d");
  const { sin, cos, PI } = Math;
  pen.translate(840, 625);
  pen.scale(4, 4);
  pen.lineWidth = 0.95;
  pen.strokeStyle = "#2042dc";

  function draw() {
    const bend = slider.valueAsNumber;
    document.querySelector("output").value = bend + "%";
    pen.clearRect(-210, -157, 420, 314);
    for (let loop = 0; loop < 96; loop++) {
      const angle = 2 * PI * loop / 96;
      const phase = angle + (bend - 68) / 16;
      pen.beginPath();
      for (let step = 0; step <= 180; step++) {
        const t = 2 * PI * step / 180;
        const x = 127 * cos(angle) + 64 * cos(t + phase);
        const y = -68 * sin(angle) + 56 * sin(t) + 26 * sin(2 * angle + phase);
        pen.lineTo(x, y);
      }
      pen.stroke();
    }
  }
  slider.addEventListener("input", draw);
  draw();
</script>
```
