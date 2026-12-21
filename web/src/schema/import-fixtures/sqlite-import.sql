CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, born DATE);
CREATE TABLE books (id INTEGER PRIMARY KEY AUTOINCREMENT, author_id INTEGER NOT NULL REFERENCES authors (id) ON DELETE CASCADE, title TEXT NOT NULL, pages INTEGER CHECK (pages > 0), cover BLOB, price NUMERIC DEFAULT 0);
CREATE INDEX books_author ON books (author_id);
CREATE UNIQUE INDEX books_title ON books (author_id, title);
