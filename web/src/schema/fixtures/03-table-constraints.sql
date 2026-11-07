-- statements: 1, in the subset: 1
CREATE TABLE orders (
  id bigint,
  customer_id bigint NOT NULL,
  total numeric(10, 2) NOT NULL,
  CONSTRAINT orders_pk PRIMARY KEY (id),
  CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT orders_total_positive CHECK (total > 0),
  UNIQUE (customer_id, total)
);
