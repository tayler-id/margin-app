CREATE TYPE mood AS ENUM ('calm', 'busy');
CREATE TABLE authors (
  id integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  name text NOT NULL,
  born date,
  CONSTRAINT authors_pkey PRIMARY KEY (id),
  CONSTRAINT authors_name_key UNIQUE (name)
);
CREATE TABLE books (
  id bigserial,
  author_id integer NOT NULL,
  title character varying(200) NOT NULL,
  pages integer,
  feeling mood DEFAULT 'calm'::mood,
  price numeric(8,2) DEFAULT 0,
  made timestamp with time zone DEFAULT now(),
  CONSTRAINT books_pkey PRIMARY KEY (id),
  CONSTRAINT books_author_id_fkey FOREIGN KEY (author_id) REFERENCES authors(id) ON DELETE CASCADE,
  CONSTRAINT books_pages_check CHECK ((pages > 0))
);
CREATE INDEX books_author ON public.books USING btree (author_id);
CREATE UNIQUE INDEX books_title ON public.books USING btree (lower((title)::text));
