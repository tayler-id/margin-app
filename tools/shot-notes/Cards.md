# Harbour cards

Each card below is an HTML block, drawn in its own frame.

```{=html}
<style>
  .row { display: flex; gap: 12px; }
  .card { flex: 1; padding: 12px 14px; border-radius: 10px; background: color-mix(in srgb, currentColor 6%, transparent); }
  .card b { display: block; font-size: 1.1em; margin-bottom: 4px; }
  .tide { font-variant-numeric: tabular-nums; }
</style>
<div class="row">
  <div class="card"><b>High water</b><span class="tide" id="high">--:--</span></div>
  <div class="card"><b>Low water</b><span class="tide" id="low">--:--</span></div>
  <div class="card"><b>Visits</b><button id="count">Count</button> <span id="n">0</span></div>
</div>
<script>
  document.getElementById("high").textContent = "06:42";
  document.getElementById("low").textContent = "12:58";
  const n = document.getElementById("n");
  document.getElementById("count").onclick = () => (n.textContent = String(Number(n.textContent) + 1));
</script>
```

The pier is forty metres long.
