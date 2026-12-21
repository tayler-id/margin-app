-- statements: 1, in the subset: 1
CREATE TABLE box (
  width numeric NOT NULL,
  height numeric NOT NULL,
  area numeric GENERATED ALWAYS AS (width * height) STORED
);
