-- statements: 2, in the subset: 2
CREATE TABLE base (id int);
CREATE UNLOGGED TABLE IF NOT EXISTS child (extra text) INHERITS (base) WITH (fillfactor = 70) TABLESPACE fast;
