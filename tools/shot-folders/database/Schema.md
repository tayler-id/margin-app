---
connection: probe
---
# Shop schema

```sql
CREATE TABLE customers (id integer PRIMARY KEY, name text NOT NULL, email text UNIQUE, phone text);
CREATE TABLE orders (id integer PRIMARY KEY, customer_id integer NOT NULL REFERENCES customers (id), total numeric NOT NULL);
```
