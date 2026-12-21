-- statements: 2, in the subset: 2
CREATE TABLE teams (id bigint PRIMARY KEY);
CREATE TABLE members (
  id bigint PRIMARY KEY,
  team_id bigint NOT NULL REFERENCES teams (id) ON DELETE CASCADE ON UPDATE RESTRICT,
  manager_id bigint REFERENCES members
);
