CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), status TEXT NOT NULL, total NUMERIC NOT NULL);
INSERT INTO customers (name) VALUES ('Ada'), ('Grace'), ('Linus');
WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250000)
INSERT INTO orders (customer_id, status, total) SELECT i % 3 + 1, CASE WHEN i % 500 = 0 THEN 'late' ELSE 'sent' END, i % 90 + 10 FROM n;
