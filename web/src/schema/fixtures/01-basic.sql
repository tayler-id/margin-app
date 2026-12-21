-- statements: 2, in the subset: 2
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE teams (
  id bigint PRIMARY KEY,
  name varchar(120) NOT NULL
);
