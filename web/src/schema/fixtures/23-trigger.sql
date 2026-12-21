-- statements: 2, in the subset: 0
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch();
CREATE RULE no_delete AS ON DELETE TO users DO INSTEAD NOTHING;
