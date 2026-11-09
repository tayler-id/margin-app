---
connection: probe
---
# Orders this month

```sql
SELECT c.name, COUNT(o.id) AS orders, SUM(o.total) AS spent
FROM customers c JOIN orders o ON o.customer_id = c.id
GROUP BY c.name ORDER BY spent DESC;
```
