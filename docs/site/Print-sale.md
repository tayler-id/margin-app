---
connection: shop
---

# Print sale

- [x] Confirm the paper size

```calc
prints = 24
price = $15
prints * price
10% off prev
```

```{=html}
<button>Reserve</button>
<style>
button { background: #141414; color: #e1f82c;
  font: 600 19px system-ui; padding: 12px 24px;
  border: 0; cursor: pointer; }
</style>
<script>
const b = document.querySelector("button");
b.onclick = () => b.textContent = "Reserved";
</script>
```

```sql
CREATE TABLE orders (
  print text,
  qty int
);
```

```sql
SELECT print, qty FROM orders;
```

| print | qty |
| --- | --- |
| Cedar | 8 |
| Dunes | 10 |
| Orchard | 6 |