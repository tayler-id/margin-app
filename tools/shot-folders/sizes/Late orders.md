---
connection: probe
sql: sqlite
---
# Late orders

Which orders went out late, and who placed them.

```sql
CREATE TABLE customers (id integer PRIMARY KEY, name text NOT NULL);
CREATE TABLE orders (
  id integer PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers (id),
  status text NOT NULL,
  total numeric NOT NULL
);
CREATE TABLE refunds (id integer PRIMARY KEY, order_id integer NOT NULL);

SELECT id, total FROM orders WHERE status = 'late';
SELECT name FROM customers WHERE name = 'Ada';
```
