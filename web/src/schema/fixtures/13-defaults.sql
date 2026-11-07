-- statements: 1, in the subset: 1
CREATE TABLE settings (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  tags text[] DEFAULT ARRAY['a', 'b']::text[],
  starts date DEFAULT (now() AT TIME ZONE 'utc')::date,
  ratio double precision DEFAULT 0.5,
  label text COLLATE "C" DEFAULT 'x'
);
