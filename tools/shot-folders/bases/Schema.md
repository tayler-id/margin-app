# Orders schema

```sql
CREATE TABLE customers (id int, PRIMARY KEY (idd));
CREATE TABLE orders (customer_id int REFERENCES gone (id), total numeric);
GRANT SELECT ON customers TO app;
```

```sql
SELECT * FROM customers WHERE strng;
```
