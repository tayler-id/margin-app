-- statements: 2, in the subset: 2
CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');
CREATE TABLE person (name text, current_mood mood NOT NULL DEFAULT 'ok');
