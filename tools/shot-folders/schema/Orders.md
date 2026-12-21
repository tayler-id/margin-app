# Orders

Checkout writes one row for each order, and each order belongs to a customer.

```sql
CREATE TABLE customers (
  id uuid,
  email text NOT NULL,
  CONSTRAINT pk_customers PRIMARY KEY (id)
);

table:orders>id:uuid.pk+customer_id:uuid.ref(customers.id).index+total:numeric(10,2).required+audit
```
