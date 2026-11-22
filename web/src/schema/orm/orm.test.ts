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
