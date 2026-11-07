-- statements: 2, in the subset: 2
CREATE TABLE billing.invoices (id bigint PRIMARY KEY, customer_id bigint REFERENCES crm.customers (id));
CREATE INDEX invoices_customer ON billing.invoices (customer_id);
