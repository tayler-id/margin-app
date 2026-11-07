-- statements: 2, in the subset: 2
-- A leading comment; with a semicolon
CREATE TABLE notes ( -- trailing
  id bigint /* block; comment */ PRIMARY KEY,
  /* outer /* nested; */ still comment */
  body text -- the text
);
/* between statements */
CREATE INDEX notes_body ON notes (body);
