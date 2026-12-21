import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sqlOf } from "../flavors/front-matter";
import { defaultDialect, mysqlDialect, parseDialect, sqliteDialect } from "./dialects";
import type { SchemaModel } from "./model";
import { parseSchema } from "./parse";
import { checkSchema } from "./rules/index";
import { compareSchemas } from "./compare";

// M51.1: Margin reads the SQL MySQL writes, from SHOW CREATE TABLE and from mysqldump.

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";

/** Each statement's kind, with an index's name, kind, columns and table, and an unread statement's reason. */
function shape(model: SchemaModel): string[] {
  return model.statements.map((one) => {
    if (one.kind === "index") return `index ${one.index.name?.name ?? "?"}${one.index.unique ? " unique" : ""}${one.index.method ? ` ${one.index.method}` : ""} on ${one.index.table.name} (${one.index.parts.map((part) => part.text).join(", ")})`;
    if (one.kind === "table") return `table ${one.table.name}`;
    if (one.kind === "unknown") return `unknown: ${one.reason}`;
    return one.kind;
  });
}

function columns(model: SchemaModel, table: string): string[] {
  return (model.tables.get(table as never)?.columns ?? []).map((column) => `${column.name} ${column.type}${column.params.length ? `(${column.params.join(",")})` : ""}${column.notNull ? " not null" : ""}${column.default ? ` default ${column.default}` : ""}${column.extra ? ` [${column.extra}]` : ""}`);
}

test("sql: mysql or sql: mysql 8 in front matter checks the note as MySQL 8", () => {
  expect([parseDialect("mysql"), parseDialect("MySQL 8"), parseDialect(" mysql8 ")]).toEqual([mysqlDialect, mysqlDialect, mysqlDialect]);
  expect(parseDialect("mysql 5")).toBeUndefined();
  expect(sqlOf("---\nsql: mysql\n---\n", defaultDialect).dialect).toBe(mysqlDialect);
});

test("SHOW CREATE TABLE's output reads with its keys, foreign key, check and indexes, and checks clean", () => {
  const model = parseSchema(fence(readFileSync(join(import.meta.dirname, "import-fixtures", "mysql-import.sql"), "utf8")), mysqlDialect);
  expect(shape(model)).toEqual([
    "table authors",
    "index name unique on authors (`name`)",
    "table books",
    "index books_title unique on books ((lower(`title`)))",
    "index books_author on books (`author_id`)",
  ]);
  expect(columns(model, "authors")).toEqual(["id int not null [AUTO_INCREMENT]", "name varchar(100) not null", "born date default NULL"]);
  expect(model.tables.get("books" as never)?.constraints.map((one) => one.kind)).toEqual(["primaryKey", "foreignKey", "check"]);
  expect(model.tables.get("books" as never)?.options).toBe("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci");
  expect(checkSchema(model).map(({ title }) => title)).toEqual([]);
});

const dump = `-- MySQL dump 10.13
/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
SET NAMES utf8mb4;
DROP TABLE IF EXISTS \`orders\`;
CREATE TABLE \`orders\` (
  \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
  \`user_id\` int unsigned NOT NULL,
  \`note\` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT 'free text',
  \`updated_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  \`spot\` point NOT NULL,
  PRIMARY KEY (\`id\`),
  KEY \`orders_user\` (\`user_id\`),
  FULLTEXT KEY \`orders_note\` (\`note\`),
  SPATIAL INDEX \`orders_spot\` (\`spot\`),
  UNIQUE INDEX (\`user_id\`, \`id\` DESC)
) ENGINE=InnoDB AUTO_INCREMENT=42 DEFAULT CHARSET=utf8mb4 COMMENT='Orders';
LOCK TABLES \`orders\` WRITE;
INSERT INTO \`orders\` VALUES (1,2,'x',NULL,POINT(0,0));
UNLOCK TABLES;`;

test("a mysqldump reads with its session lines passed over, ON UPDATE apart from the default, and each kind of key", () => {
  const model = parseSchema(fence(dump), mysqlDialect);
  expect(shape(model)).toEqual([
    "remark",
    "remark",
    "drop",
    "table orders",
    "index orders_user on orders (`user_id`)",
    "index orders_note fulltext on orders (`note`)",
    "index orders_spot spatial on orders (`spot`)",
    "index ? unique on orders (`user_id`, `id` DESC)",
    "remark",
    "query",
    "remark",
  ]);
  expect(columns(model, "orders")).toEqual([
    "id bigint not null [unsigned AUTO_INCREMENT]",
    "user_id int not null [unsigned]",
    "note text [CHARACTER SET utf8mb4 COMMENT 'free text']",
    "updated_at timestamp default CURRENT_TIMESTAMP [ON UPDATE CURRENT_TIMESTAMP]",
    "spot point not null",
  ]);
  expect(model.tables.get("orders" as never)?.options).toBe("ENGINE=InnoDB AUTO_INCREMENT=42 DEFAULT CHARSET=utf8mb4 COMMENT='Orders'");
  expect(checkSchema(model).map(({ title }) => title)).toEqual([]);
});

test("a type MySQL refuses is flagged, as make sql-live found for uuid", () => {
  expect(checkSchema(parseSchema(fence("CREATE TABLE `t` (`id` uuid PRIMARY KEY);"), mysqlDialect)).map(({ title }) => title)).toEqual(["MySQL 8 has no type uuid"]);
});

test("in PostgreSQL a column may still be named key or index, since only a MySQL note reads KEY lines", () => {
  const model = parseSchema(fence("CREATE TABLE t (key varchar(10) NOT NULL, index int);"), defaultDialect);
  expect(shape(model)).toEqual(["table t"]);
  expect(columns(model, "t")).toEqual(["key varchar(10) not null", "index int"]);
});

// M51.F1: MySQL keeps an index's name per table, where PostgreSQL keeps it per schema.
test("keys named alike on two MySQL tables, or named like their table, check clean, and a second key of one name on one table does not", () => {
  const alike = "CREATE TABLE `a` (`id` int NOT NULL, `uid` int, PRIMARY KEY (`id`), KEY `uid` (`uid`), KEY `a` (`id`));\nCREATE TABLE `b` (`id` int NOT NULL, `uid` int, PRIMARY KEY (`id`), KEY `uid` (`uid`));";
  expect(checkSchema(parseSchema(fence(alike), mysqlDialect)).map(({ title }) => title)).toEqual([]);
  const twice = "CREATE TABLE `a` (`id` int, KEY `k` (`id`), KEY `k` (`id`));";
  expect(checkSchema(parseSchema(fence(twice), mysqlDialect)).map(({ title, explanation }) => [title, explanation])).toEqual([["a already has an index k", "MySQL refuses a second index of this name on one table."]]);
  const pg = "CREATE TABLE a (id int);\nCREATE TABLE b (id int);\nCREATE INDEX uid ON a (id);\nCREATE INDEX uid ON b (id);";
  expect(checkSchema(parseSchema(fence(pg), defaultDialect)).map(({ title, explanation }) => [title, explanation])).toEqual([["uid is already an index", "PostgreSQL refuses a second object of this name."]]);
});

test("Compare with Database matches a MySQL key by its table and name, so another table's key of that name hides nothing", () => {
  const note = parseSchema(fence("CREATE TABLE `a` (`id` int, KEY `uid` (`id`));\nCREATE TABLE `b` (`id` int, KEY `uid` (`id`));"), mysqlDialect);
  const server = parseSchema(fence("CREATE TABLE `a` (`id` int, KEY `uid` (`id`));\nCREATE TABLE `b` (`id` int);"), mysqlDialect);
  expect(compareSchemas(note, server, "local").findings.map(({ title }) => title)).toEqual(["local has no index uid on b"]);
});

// M51.F2: what the critic found the reader and Compare still got wrong.
test("a key part with a prefix length names its column, so a misspelt one is found", () => {
  const model = parseSchema(fence("CREATE TABLE `t` (`name` varchar(100), KEY `n` (`name`(10)), KEY `m` (`nme`(3)));"), mysqlDialect);
  const parts = model.statements.flatMap((one) => (one.kind === "index" ? one.index.parts.map((part) => part.column?.name ?? `(${part.text})`) : []));
  expect(parts).toEqual(["name", "nme"]);
  expect(checkSchema(model).map(({ title }) => title)).toEqual(["t has no column nme"]);
});

test("DEFAULT NULL reads as the default NULL in PostgreSQL and SQLite too", () => {
  for (const dialect of [defaultDialect, sqliteDialect]) expect(parseSchema(fence("CREATE TABLE t (a int DEFAULT NULL);"), dialect).tables.get("t" as never)?.columns[0]?.default).toBe("NULL");
});

test("a MySQL note reads CONSTRAINT x UNIQUE KEY, CHECK ... ENFORCED and a backslash in a string", () => {
  const model = parseSchema(
    fence("CREATE TABLE `t` (\n  `id` int CHECK (`id` > 0) NOT ENFORCED,\n  `a` int COMMENT 'it\\'s',\n  CONSTRAINT `x` UNIQUE KEY (`id`),\n  CONSTRAINT `y` UNIQUE KEY `u2` (`a`),\n  CONSTRAINT `c` CHECK (`a` < 9) ENFORCED\n);\nINSERT INTO `t` VALUES (1, 'x\\';y');"),
    mysqlDialect,
  );
  expect(shape(model)).toEqual(["table t", "query"]);
  expect(model.tables.get("t" as never)?.constraints.map((one) => `${one.kind} ${one.name?.name ?? ""}`.trim())).toEqual(["check", "unique x", "unique u2", "check c"]);
});

test("an ENUM value with a comma stays one value", () => {
  for (const dialect of [mysqlDialect, defaultDialect]) expect(parseSchema(fence("CREATE TABLE t (e enum('a,b', 'c'));"), dialect).tables.get("t" as never)?.columns[0]?.params).toEqual(["'a,b'", "'c'"]);
});

test("Compare with Database tells int from int unsigned", () => {
  const note = parseSchema(fence("CREATE TABLE `t` (`id` int NOT NULL);"), mysqlDialect);
  const server = parseSchema(fence("CREATE TABLE `t` (`id` int unsigned NOT NULL);"), mysqlDialect);
  expect(compareSchemas(note, server, "local").findings.map(({ title }) => title)).toEqual(["t.id is int here and int unsigned on local"]);
});
