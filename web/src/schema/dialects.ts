export type DialectId = "postgresql" | "sqlite" | "mysql";

export type Feature = "nullsNotDistinct" | "columnCompression" | "multirange";

export interface Dialect {
  readonly id: DialectId;
  readonly version: number;
  /** Each built-in type, in lower case, with the version that first had it. */
  readonly types: ReadonlyMap<string, number>;
  /** Each feature that came within the versions Margin holds, with its first version. */
  readonly features: ReadonlyMap<Feature, number>;
  readonly maxIdentifier: number;
  /** SQLite takes any word as a type, so no type is unknown there. */
  readonly anyType: boolean;
}

const versions = [13, 14, 15, 16, 17] as const;

const everyVersion = `bigint int8 bigserial serial8 bit varbit boolean bool box bytea char character cidr circle date decimal float float4 float8 inet int int2 int4 integer
  interval json jsonb jsonpath line lseg macaddr macaddr8 money name numeric oid path pg_lsn pg_snapshot point polygon real serial serial2 serial4
  smallint smallserial text time timestamp timestamptz timetz tsquery tsvector txid_snapshot uuid varchar xml
  bpchar cid int2vector oidvector pg_node_tree refcursor tid xid xid8
  regclass regcollation regconfig regdictionary regnamespace regoper regoperator regproc regprocedure regrole regtype
  int4range int8range numrange tsrange tstzrange daterange`.split(/\s+/);

const everyVersionPhrases = ["bit varying", "character varying", "double precision", "time with time zone", "time without time zone", "timestamp with time zone", "timestamp without time zone"];

const multiranges = ["int4multirange", "int8multirange", "nummultirange", "tsmultirange", "tstzmultirange", "datemultirange"];

const types: ReadonlyMap<string, number> = new Map([...[...everyVersion, ...everyVersionPhrases].map((name): [string, number] => [name, 0]), ...multiranges.map((name): [string, number] => [name, 14])]);

const features: ReadonlyMap<Feature, number> = new Map<Feature, number>([
  ["columnCompression", 14],
  ["multirange", 14],
  ["nullsNotDistinct", 15],
]);

const dialects: ReadonlyMap<number, Dialect> = new Map(versions.map((version) => [version, { id: "postgresql", version, types, features, maxIdentifier: 63, anyType: false }]));

function held(version: number): Dialect | undefined {
  return dialects.get(version);
}

const newest = held(versions[versions.length - 1] ?? 0);
if (!newest) throw new Error("no dialect is held");
export const defaultDialect: Dialect = newest;

/** For a note that holds a SQLite schema, as Import Schema gives one. */
export const sqliteDialect: Dialect = { id: "sqlite", version: 3, types: new Map(), features: new Map(), maxIdentifier: Number.MAX_SAFE_INTEGER, anyType: true };

/** Reads `postgresql 16`, or `sqlite`. A name alone means the newest version. */
export function parseDialect(text: string): Dialect | undefined {
  if (/^\s*sqlite3?\s*$/i.test(text)) return sqliteDialect;
  const match = /^\s*(?:postgresql|postgres)(?:\s+(\d+))?\s*$/i.exec(text);
  if (!match) return undefined;
  return match[1] === undefined ? defaultDialect : held(Number(match[1]));
}

/** MySQL's type names. `make sql-live` made a table with a column of each in a real MySQL, which took them all and refused uuid. */
const mysqlTypes = `tinyint smallint mediumint int integer bigint decimal dec numeric fixed float double real bit bool boolean
  date datetime timestamp time year char varchar binary varbinary tinyblob blob mediumblob longblob tinytext text mediumtext longtext
  enum set json geometry point linestring polygon multipoint multilinestring multipolygon geometrycollection`.split(/\s+/);

/**
 * MySQL 8, as a database a schema can be copied for (M22.3). `parseDialect` does not read it, so a
 * note cannot be marked as MySQL until Margin's reader knows backticks.
 */
export const mysqlDialect: Dialect = { id: "mysql", version: 8, types: new Map([...mysqlTypes, "double precision"].map((name): [string, number] => [name, 0])), features: new Map(), maxIdentifier: 64, anyType: false };

export function firstVersion(dialect: Dialect, feature: Feature): number | undefined {
  return dialect.features.get(feature);
}

export function hasFeature(dialect: Dialect, feature: Feature): boolean {
  const first = firstVersion(dialect, feature);
  return first !== undefined && first <= dialect.version;
}

/** Whether a type is built in, by its name as written. In PostgreSQL an array counts as its element type, and MySQL has no arrays. */
export function hasType(dialect: Dialect, name: string): boolean {
  const base = name.toLowerCase().replace(/(?:\[\])+$/, "").replace(/\s+/g, " ").trim();
  if (dialect.anyType) return true;
  if (dialect.id === "mysql" && /\[\]\s*$/.test(name)) return false;
  const first = dialect.types.get(base);
  return first !== undefined && first <= dialect.version;
}

const typeAliases: ReadonlyMap<string, string> = new Map([
  ["int", "integer"],
  ["int4", "integer"],
  ["serial", "integer"],
  ["serial4", "integer"],
  ["int8", "bigint"],
  ["bigserial", "bigint"],
  ["serial8", "bigint"],
  ["int2", "smallint"],
  ["smallserial", "smallint"],
  ["serial2", "smallint"],
  ["decimal", "numeric"],
  ["float", "double precision"],
  ["float8", "double precision"],
  ["float4", "real"],
  ["bool", "boolean"],
  ["varchar", "character varying"],
  ["char", "character"],
  ["varbit", "bit varying"],
  ["timestamptz", "timestamp with time zone"],
  ["timestamp", "timestamp without time zone"],
  ["timetz", "time with time zone"],
  ["time", "time without time zone"],
]);

/** The name that stands for a type and its aliases, so `int4`, `serial` and `integer` compare equal. */
export function canonicalType(name: string): string {
  const lower = name.toLowerCase().replace(/\s+/g, " ").trim();
  const base = lower.replace(/(?:\[\])+$/, "");
  return (typeAliases.get(base) ?? base) + lower.slice(base.length);
}

/** The version a type first appeared in, when it is newer than this dialect. */
export function typeArrivesLater(dialect: Dialect, name: string): number | undefined {
  const first = dialect.types.get(name.toLowerCase().replace(/(?:\[\])+$/, ""));
  return first !== undefined && first > dialect.version ? first : undefined;
}

export function dialectName(dialect: Dialect): string {
  return dialect.id === "sqlite" ? "SQLite" : `${dialect.id === "mysql" ? "MySQL" : "PostgreSQL"} ${dialect.version}`;
}
