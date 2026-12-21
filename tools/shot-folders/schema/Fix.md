# Fix

What an order points at.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id)
);

SELECT id FROM orders WHERE user_id = NULL;
```
