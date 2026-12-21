-- statements: 2, in the subset: 2
CREATE TABLE tag (name text, scope text, UNIQUE NULLS NOT DISTINCT (name, scope));
CREATE UNIQUE INDEX tag_one ON tag (name) NULLS NOT DISTINCT;
