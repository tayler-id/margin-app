-- statements: 2, in the subset: 0
CREATE FUNCTION touch() RETURNS trigger AS $body$
BEGIN
  NEW.updated_at := now(); -- a semicolon; in a comment
  RETURN NEW;
END;
$body$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE noop() LANGUAGE sql AS 'SELECT 1; SELECT 2';
