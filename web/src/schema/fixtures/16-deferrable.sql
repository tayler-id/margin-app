-- statements: 2, in the subset: 2
CREATE TABLE node (
  id bigint PRIMARY KEY,
  parent bigint REFERENCES node (id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE node ADD CONSTRAINT node_self FOREIGN KEY (parent) REFERENCES node (id) NOT DEFERRABLE;
