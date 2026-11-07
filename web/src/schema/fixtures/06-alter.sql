-- statements: 3, in the subset: 3
ALTER TABLE orders ADD CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id) NOT VALID;
ALTER TABLE ONLY orders ADD CONSTRAINT orders_status CHECK (status IN ('open', 'closed'));
ALTER TABLE IF EXISTS public.users ADD CONSTRAINT users_email UNIQUE (email);
