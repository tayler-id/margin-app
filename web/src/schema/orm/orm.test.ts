import { expect, test } from "vitest";
import { defaultDialect } from "../dialects";
import type { Constraint, SchemaModel } from "../model";
import { parseSchema } from "../parse";
import { reviewNote } from "../review";

// M36.2: Prisma and Rails models read into the schema model beside sql blocks (D49).

const fence = (language: string, body: string): string => `# Models\n\n\`\`\`${language}\n${body}\`\`\`\n`;

function constraintOf(one: Constraint): string {
  const names = (refs: readonly { name: string }[]): string => refs.map(({ name }) => name).join(", ");
  if (one.kind === "primaryKey") return `primary key (${names(one.columns)})`;
  if (one.kind === "unique") return `unique (${names(one.columns)})`;
  if (one.kind === "foreignKey") return `foreign key (${names(one.columns)}) references ${one.table.name} (${names(one.refColumns)})${one.onDelete ? ` on delete ${one.onDelete}` : ""}`;
  return one.kind;
}

/** Each table with its columns and constraints, then each index and enum, as plain lines. */
function summary(model: SchemaModel): string[] {
  const tables = [...model.tables.values()].flatMap((table) => [
    `table ${table.name}`,
    ...table.columns.map((column) => `  ${column.name} ${column.type}${column.params.length > 0 ? `(${column.params.join(", ")})` : ""}${column.notNull ? " not null" : ""}${column.default === undefined ? "" : ` default ${column.default}`}`),
    ...table.constraints.map((one) => `  ${constraintOf(one)}`),
  ]);
  const rest = model.statements.flatMap((one) => {
    if (one.kind === "index") return [`${one.index.unique ? "unique " : ""}index ${one.index.name?.name ?? ""} on ${one.index.table.name} (${one.index.parts.map(({ text }) => text).join(", ")})`];
    if (one.kind === "enum") return [`enum ${one.name} (${one.values.join(", ")})`];
    if (one.kind === "unknown") return [`not read: ${one.reason}`];
    return [];
  });
  return [...tables, ...rest];
}

const prisma = `enum Role {
  USER
  ADMIN
}

model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique @db.VarChar(255)
  name      String?
  role      Role     @default(USER)
  createdAt DateTime @default(now())
  posts     Post[]

  @@map("users")
}

model Post {
  id       Int    @id @default(autoincrement())
  title    String
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)
  authorId Int
  tags     Json?

  @@index([authorId])
  @@unique([title, authorId])
}
`;

test("a Prisma schema reads into tables, keys, indexes and enums", () => {
  expect(summary(parseSchema(fence("prisma", prisma), defaultDialect))).toEqual([
    "table users",
    "  id integer not null default autoincrement()",
    "  email varchar(255) not null",
    "  name text",
    "  role Role not null default 'USER'",
    "  createdAt timestamp(3) not null default now()",
    "  primary key (id)",
    "  unique (email)",
    "table Post",
    "  id integer not null default autoincrement()",
    "  title text not null",
    "  authorId integer not null",
    "  tags jsonb",
    "  primary key (id)",
    "  foreign key (authorId) references users (id) on delete cascade",
    "  unique (title, authorId)",
    "enum Role (USER, ADMIN)",
    "index  on Post (authorId)",
  ]);
});

test("a Prisma field Margin cannot place is marked and the rest still reads", () => {
  const model = parseSchema(fence("prisma", "model Shape {\n  id   Int @id\n  area Unsupported(\"circle\")\n}\n"), defaultDialect);
  expect(summary(model)).toEqual(["table Shape", "  id integer not null", "  primary key (id)", "not read: Margin cannot read the Prisma type Unsupported(\"circle\")."]);
});

const rails = `ActiveRecord::Schema[7.1].define(version: 2026_11_01_000000) do
  create_table "users", force: :cascade do |t|
    t.string "email", null: false
    t.string "name"
    t.boolean "admin", default: false, null: false
    t.datetime "created_at", null: false
    t.index ["email"], name: "index_users_on_email", unique: true
  end

  create_table "posts", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "title", limit: 200
    t.decimal "price", precision: 10, scale: 2
    t.text "body"
    t.index ["user_id"], name: "index_posts_on_user_id"
  end

  create_table "tags", id: false, force: :cascade do |t|
    t.string "name"
  end

  add_foreign_key "posts", "users"
end
`;

test("a Rails schema.rb reads into tables with their own id, indexes and foreign keys", () => {
  expect(summary(parseSchema(fence("ruby", rails), defaultDialect))).toEqual([
    "table users",
    "  id bigint not null",
    "  email character varying not null",
    "  name character varying",
    "  admin boolean not null default false",
    "  created_at timestamp(6) not null",
    "  primary key (id)",
    "table posts",
    "  id bigint not null",
    "  user_id bigint not null",
    "  title character varying(200)",
    "  price numeric(10, 2)",
    "  body text",
    "  primary key (id)",
    "  foreign key (user_id) references users (id)",
    "table tags",
    "  name character varying",
    "unique index index_users_on_email on users (email)",
    "index index_posts_on_user_id on posts (user_id)",
  ]);
});

test("a Ruby block with no create_table reads as no schema", () => {
  expect(summary(parseSchema(fence("ruby", "puts 'hello'\n"), defaultDialect))).toEqual([]);
});

test("Review runs on a Prisma note, and finds a foreign key with no index at its field", () => {
  const note = fence("prisma", "model Team {\n  id Int @id\n}\n\nmodel Player {\n  id     Int  @id\n  team   Team @relation(fields: [teamId], references: [id])\n  teamId Int\n}\n");
  const findings = reviewNote(note, defaultDialect, {});
  expect(findings.map(({ rule, span }) => `${rule} ${note.slice(span.from, span.to)}`)).toEqual(["foreign-key-no-index team   Team @relation(fields: [teamId], references: [id])"]);
});

// M36.3: Django and SQLAlchemy models read into the schema model (D49).

const django = `from django.db import models

class Author(models.Model):
    name = models.CharField(max_length=100)
    email = models.EmailField(unique=True)
    bio = models.TextField(null=True, blank=True)

    def __str__(self):
        return self.name

class Book(models.Model):
    title = models.CharField(max_length=200, db_index=True)
    author = models.ForeignKey(
        Author,
        on_delete=models.CASCADE,
    )
    price = models.DecimalField(max_digits=8, decimal_places=2)
    published = models.DateField(null=True)
    in_print = models.BooleanField(default=True)
    tags = models.ArrayField(models.CharField(max_length=20))

    class Meta:
        db_table = "books"
        unique_together = [("title", "author")]
`;

test("Django models read into tables with Django's own id, keys and indexes", () => {
  expect(summary(parseSchema(fence("python", django), defaultDialect))).toEqual([
    "table author",
    "  id bigint not null",
    "  name character varying(100) not null",
    "  email character varying(254) not null",
    "  bio text",
    "  primary key (id)",
    "  unique (email)",
    "table books",
    "  id bigint not null",
    "  title character varying(200) not null",
    "  author_id bigint not null",
    "  price numeric(8, 2) not null",
    "  published date",
    "  in_print boolean not null default true",
    "  primary key (id)",
    "  foreign key (author_id) references author (id) on delete cascade",
    "  unique (title, author_id)",
    "index  on books (title)",
    "not read: Margin cannot read the Django field type ArrayField.",
  ]);
});

const sqlalchemy = `from typing import Optional
from sqlalchemy import Column, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    name = Column(String(50), nullable=False)
    bio = Column(Text)

class Post(Base):
    __tablename__ = "posts"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), index=True)
    summary: Mapped[Optional[str]]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    slug: Mapped[str] = mapped_column(unique=True)
`;

test("SQLAlchemy models read in the Column form and the Mapped form", () => {
  expect(summary(parseSchema(fence("python", sqlalchemy), defaultDialect))).toEqual([
    "table users",
    "  id integer not null",
    "  name character varying(50) not null",
    "  bio text",
    "  primary key (id)",
    "table posts",
    "  id integer not null",
    "  title character varying(200) not null",
    "  summary character varying",
    "  user_id integer not null",
    "  slug character varying not null",
    "  primary key (id)",
    "  foreign key (user_id) references users (id) on delete cascade",
    "  unique (slug)",
    "index  on posts (title)",
  ]);
});

test("a Python block with no model reads as no schema, a plain class and an abstract base included", () => {
  expect(summary(parseSchema(fence("python", "def square(n):\n    return n * n\n"), defaultDialect))).toEqual([]);
  const plain = "class Point:\n    x = Column(Integer)\n\nclass Base(DeclarativeBase):\n    __abstract__ = True\n    id = Column(Integer, primary_key=True)\n\nclass Shape(Base):\n    __tablename__ = \"shapes\"\n    sides = Column(Integer)\n";
  expect(summary(parseSchema(fence("python", plain), defaultDialect))).toEqual(["table shapes", "  sides integer"]);
});
