CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), total NUMERIC NOT NULL, placed TEXT);
CREATE INDEX orders_by_customer ON orders (customer_id);
INSERT INTO customers (name, email) VALUES ('Ada', 'ada@example.test'), ('Grace', 'grace@example.test'), ('Linus', 'linus@example.test');
INSERT INTO orders (customer_id, total, placed) VALUES (1, 120.50, '2026-11-01'), (2, 89.00, '2026-11-03'), (1, 42.25, '2026-11-05'), (3, 310.00, '2026-11-07');
