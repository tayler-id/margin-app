-- statements: 3, in the subset: 3
COMMENT ON TABLE notes IS E'one\'s; two';
COMMENT ON TABLE notes IS $tag$ a; $$ b; $tag$;
INSERT INTO notes (body) VALUES ('a''b;c'), (U&'d\0061t\+000061');
