-- statements: 1, in the subset: 1
CREATE TABLE types (
  a numeric(10, 2),
  b character varying(20),
  c timestamp(3) with time zone,
  d time without time zone,
  e int[][],
  f interval year to month,
  g bit varying(8),
  h public.my_type
);
