# Order total

The conference charges $12 per printed handbook.

```{=html}
<style>
  body { margin: 0; color: #141414; font: 16px system-ui; }
  label, footer { display: flex; align-items: center; justify-content: space-between; }
  input { width: 100%; margin: 24px 0; accent-color: #141414; cursor: ew-resize; }
  input:focus-visible { outline: 2px solid #141414; outline-offset: 4px; }
  footer { padding-top: 16px; }
  output {
    background: #141414;
    color: #e1f82c;
    padding: .1em .35em;
    font-size: 36px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
</style>
<label for="qty">Printed handbooks <span id="quantity"></span></label>
<input id="qty" type="range" min="1" max="10" value="2">
<footer>$12 per copy <output for="qty"></output></footer>
<script>
  const qty = document.querySelector("#qty");
  function update() {
    document.querySelector("#quantity").textContent = qty.value;
    document.querySelector("output").textContent = "$" + qty.value * 12;
  }
  qty.addEventListener("input", update);
  update();
</script>
```
