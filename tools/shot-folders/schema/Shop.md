```sql
CREATE TABLE customers (id uuid PRIMARY KEY, email text UNIQUE);
CREATE TABLE orders (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers
);
```
