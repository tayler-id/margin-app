-- statements: 1, in the subset: 1
CREATE TABLE ranges (
  lo int,
  hi int,
  CHECK ((lo IS NULL AND hi IS NULL) OR (lo < hi AND (hi - lo) > (1 + (2 * 3)))) NO INHERIT
);
