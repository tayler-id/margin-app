-- statements: 2, in the subset: 2
CREATE TABLE "Order Items" (
  "Id" bigint PRIMARY KEY,
  "the ""quoted"" one" text,
  "select" int
);
CREATE INDEX "Odd Index" ON "Order Items" ("the ""quoted"" one");
