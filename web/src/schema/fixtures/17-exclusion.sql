-- statements: 1, in the subset: 1
CREATE TABLE booking (
  room int,
  during tstzrange,
  EXCLUDE USING gist (room WITH =, during WITH &&) WHERE (room > 0)
);
