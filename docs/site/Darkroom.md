# Darkroom test strip

**Ilford Multigrade** · 8 × 10 in

- [ ] Set the aperture to f/8
- [ ] Expose for **5 seconds**

```{=html}
<output role="timer">05.00</output>
<button id="start">Start</button>
<button id="reset">Reset</button>

<style>
  body {
    margin: 0;
    padding: 5vw 0 7vw;
    background: #ffca20;
    color: #19160f;
    text-align: center;
    font-family: system-ui;
  }
  output {
    display: block;
    font-size: 30vw;
    font-weight: 650;
    letter-spacing: -.025em;
    line-height: 1.18;
    font-variant-numeric: tabular-nums;
  }
  button {
    font: 550 max(16px, 4.5vw) system-ui;
    color: inherit;
    background: #ffe390;
    border: none;
    border-radius: 6em;
    width: 34%;
    padding: .6em 0;
    margin: 3vw 1vw 0;
    cursor: pointer;
  }
  #start { color: white; background: #19160f; }
  button:active { transform: scale(.96); }
</style>

<script>
  const display = document.querySelector("output");
  const start = document.querySelector("#start");
  const reset = document.querySelector("#reset");
  const duration = Number(display.value) * 1000;
  let left = duration;
  let frame;
  function show() {
    display.value = (left / 1000).toFixed(2).padStart(5, "0");
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = null;
    start.textContent = left ? "Resume" : "Again";
  }
  start.onclick = () => {
    if (frame != null) return stop();
    const end = performance.now() + (left || duration);
    start.textContent = "Pause";
    function tick() {
      left = Math.max(0, end - performance.now());
      show();
      if (left) frame = requestAnimationFrame(tick);
      else stop();
    }
    tick();
  };
  reset.onclick = () => {
    stop();
    left = duration;
    show();
    start.textContent = "Start";
  };
</script>
```
