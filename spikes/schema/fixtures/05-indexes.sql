-- statements: 5, in the subset: 5
CREATE INDEX users_email_idx ON users (email);
CREATE UNIQUE INDEX users_lower_email ON users (lower(email));
CREATE INDEX CONCURRENTLY IF NOT EXISTS docs_body ON docs USING gin (to_tsvector('english', body));
CREATE INDEX orders_open ON orders (customer_id) INCLUDE (total) WHERE status = 'open';
CREATE INDEX ON events (created_at DESC NULLS LAST);
