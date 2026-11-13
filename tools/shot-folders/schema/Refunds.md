# Refunds

A refund points at the order it pays back.

```sql
table:refunds>id:uuid.pk+order_id:uuid.ref(orders.id).index+amount:numeric(10,2).required
```
