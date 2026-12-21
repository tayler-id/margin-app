-- statements: 5, in the subset: 5
SELECT id, email FROM users WHERE id = 1;
WITH recent AS (SELECT * FROM orders) SELECT count(*) FROM recent;
INSERT INTO users (id, email) VALUES (1, 'a;b@example.com') ON CONFLICT DO NOTHING;
UPDATE users SET email = 'x' WHERE id = 1;
DELETE FROM users WHERE id = 1;
