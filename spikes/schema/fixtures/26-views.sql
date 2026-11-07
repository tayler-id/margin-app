-- statements: 3, in the subset: 0
CREATE VIEW open_orders AS SELECT * FROM orders WHERE status = 'open';
CREATE MATERIALIZED VIEW totals AS SELECT customer_id, sum(total) FROM orders GROUP BY 1 WITH NO DATA;
REFRESH MATERIALIZED VIEW CONCURRENTLY totals;
