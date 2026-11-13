# Review

Orders and who placed them.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text UNIQUE
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id)
);
CREATE TABLE events (
  name text NOT NULL
);

SELECT * FROM orders WHERE user_id = $1 LIMIT 20;
```
