-- statements: 2, in the subset: 2
CREATE TABLE measurement (at date NOT NULL, value int) PARTITION BY RANGE (at);
CREATE TABLE measurement_y26 PARTITION OF measurement FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
