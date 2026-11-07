export type DialectId = "postgresql";

export type Feature = "nullsNotDistinct" | "columnCompression" | "multirange";

export interface Dialect {
  readonly id: DialectId;
  readonly version: number;
  /** Each built-in type, in lower case, with the version that first had it. */
  readonly types: ReadonlyMap<string, number>;
  /** Each feature that came within the versions Margin holds, with its first version. */
  readonly features: ReadonlyMap<Feature, number>;
  readonly maxIdentifier: number;
}

const versions = [13, 14, 15, 16, 17] as const;

const everyVersion = `bigint int8 bigserial serial8 bit varbit boolean bool box bytea char character cidr circle date decimal float float4 float8 inet int int2 int4 integer
  interval json jsonb jsonpath line lseg macaddr macaddr8 money name numeric oid path pg_lsn pg_snapshot point polygon real regclass regproc regtype serial serial2 serial4
  smallint smallserial text time timestamp timestamptz timetz tsquery tsvector txid_snapshot uuid varchar xml
  int4range int8range numrange tsrange tstzrange daterange`.split(/\s+/);

const everyVersionPhrases = ["bit varying", "character varying", "double precision", "time with time zone", "time without time zone", "timestamp with time zone", "timestamp without time zone"];

const multiranges = ["int4multirange", "int8multirange", "nummultirange", "tsmultirange", "tstzmultirange", "datemultirange"];

const types: ReadonlyMap<string, number> = new Map([...[...everyVersion, ...everyVersionPhrases].map((name): [string, number] => [name, 0]), ...multiranges.map((name): [string, number] => [name, 14])]);

const features: ReadonlyMap<Feature, number> = new Map<Feature, number>([
  ["columnCompression", 14],
  ["multirange", 14],
  ["nullsNotDistinct", 15],
]);

const dialects: ReadonlyMap<number, Dialect> = new Map(versions.map((version) => [version, { id: "postgresql", version, types, features, maxIdentifier: 63 }]));

function held(version: number): Dialect | undefined {
  return dialects.get(version);
}

const newest = held(versions[versions.length - 1] ?? 0);
if (!newest) throw new Error("no dialect is held");
export const defaultDialect: Dialect = newest;

/** Reads `postgresql 16`. A name alone means the newest version. */
export function parseDialect(text: string): Dialect | undefined {
  const match = /^\s*(?:postgresql|postgres)(?:\s+(\d+))?\s*$/i.exec(text);
  if (!match) return undefined;
  return match[1] === undefined ? defaultDialect : held(Number(match[1]));
}

export function firstVersion(dialect: Dialect, feature: Feature): number | undefined {
  return dialect.features.get(feature);
}

export function hasFeature(dialect: Dialect, feature: Feature): boolean {
  const first = firstVersion(dialect, feature);
  return first !== undefined && first <= dialect.version;
}

/** Whether a type is built in, by its name as written. An array counts as its element type. */
export function hasType(dialect: Dialect, name: string): boolean {
  const base = name.toLowerCase().replace(/(?:\[\])+$/, "").replace(/\s+/g, " ").trim();
  const first = dialect.types.get(base);
  return first !== undefined && first <= dialect.version;
}

export function dialectName(dialect: Dialect): string {
  return `PostgreSQL ${dialect.version}`;
}
