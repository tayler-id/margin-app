# HTML in a Markdown note

Type H<sub>2</sub>O in the 18<sup>th</sup> row and press <kbd>Return</kbd>.

## Code sample

```html
<button>Count</button>
```

## Live HTML

```{=html}
<button>Count</button> <output>0</output>
<script>
  const total = document.querySelector("output");
  document.querySelector("button").onclick = () => {
    total.value = Number(total.value) + 1;
  };
</script>
```
