-- statements: 4, in the subset: 0
CREATE DOMAIN email AS text CHECK (VALUE LIKE '%@%');
CREATE POLICY own_rows ON notes USING (owner = current_user);
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
CREATE STATISTICS s1 (dependencies) ON a, b FROM t;
