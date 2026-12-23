# Order total

The conference charges $12 per printed handbook.

```{=html}
<style>
  body { margin: 0; color: #1d1d20; font: 16px system-ui; }
  label, footer { display: flex; align-items: center; justify-content: space-between; }
  input { width: 100%; margin: 24px 0; accent-color: #222; }
  footer { padding-top: 16px; border-top: 1px solid #ccc; }
  output { font-size: 28px; font-weight: 600; font-variant-numeric: tabular-nums; }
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
