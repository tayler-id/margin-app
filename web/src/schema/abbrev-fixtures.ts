/** One rule of the abbreviation grammar, with an abbreviation that uses it and the SQL it expands to under the default settings. */
export interface AbbrevFixture {
  readonly rule: string;
  readonly abbreviation: string;
  readonly sql: string;
}

/** An abbreviation that cannot be read, the sentence it gets, and where in it the fault is. */
export interface AbbrevFault {
  readonly abbreviation: string;
  readonly error: string;
  readonly at: number;
}

const table = (name: string, ...lines: string[]): string => `CREATE TABLE ${name} (\n${lines.map((line) => `  ${line}`).join(",\n")}\n);`;

/**
 * The grammar by example (M21.5). `docs/schema-abbreviations.md` is generated from these two
 * tables, and `abbrev.test.ts` asserts every row, so the doc cannot say what the code does not do.
 */
export const abbrevFixtures: readonly AbbrevFixture[] = [
  { rule: "`table:name>` starts a table, and `+` joins its columns, each `name:type`.", abbreviation: "table:users>id:uuid+email:text", sql: table("users", "id uuid", "email text") },
  { rule: "A type keeps its size, and a comma in it gets a space.", abbreviation: "table:prices>code:varchar(8)+amount:numeric(10,2)", sql: table("prices", "code varchar(8)", "amount numeric(10, 2)") },
  { rule: "`.required` makes a column `NOT NULL`.", abbreviation: "table:users>email:text.required", sql: table("users", "email text NOT NULL") },
  { rule: "`.pk` makes the column the table's primary key, named by the convention.", abbreviation: "table:users>id:uuid.pk", sql: table("users", "id uuid", "CONSTRAINT pk_users PRIMARY KEY (id)") },
  {
    rule: "`.pk` on several columns makes one key of all of them, in the order written.",
    abbreviation: "table:members>team_id:bigint.pk+user_id:bigint.pk",
    sql: table("members", "team_id bigint", "user_id bigint", "CONSTRAINT pk_members PRIMARY KEY (team_id, user_id)"),
  },
  { rule: "`.unique` adds a unique constraint on the column.", abbreviation: "table:users>email:text.unique", sql: table("users", "email text", "CONSTRAINT uq_users_email UNIQUE (email)") },
  {
    rule: "`.ref(table.column)` adds a foreign key to that column, and `.ref(table)` one to the table's own key.",
    abbreviation: "table:orders>user_id:uuid.ref(users.id)+team_id:bigint.ref(teams)",
    sql: table("orders", "user_id uuid", "team_id bigint", "CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id)", "CONSTRAINT fk_orders_team_id FOREIGN KEY (team_id) REFERENCES teams"),
  },
  { rule: "`.index` adds an index on the column, after the table.", abbreviation: "table:users>email:text.index", sql: `${table("users", "email text")}\nCREATE INDEX idx_users_email ON users (email);` },
  {
    rule: "A name with no type is a shortcut for several columns. Margin comes with `audit`, two timestamps. Your own go in `.margin/schema.json`, and you never need one.",
    abbreviation: "table:users>id:uuid.pk+audit",
    sql: table("users", "id uuid", "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP", "updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP", "CONSTRAINT pk_users PRIMARY KEY (id)"),
  },
  {
    rule: "Modifiers combine in any order. Constraints follow the columns: the key, then unique constraints, then foreign keys.",
    abbreviation: "table:users>id:uuid.pk+email:text.required.unique+team_id:bigint.ref(teams.id).index.required",
    sql: `${table(
      "users",
      "id uuid",
      "email text NOT NULL",
      "team_id bigint NOT NULL",
      "CONSTRAINT pk_users PRIMARY KEY (id)",
      "CONSTRAINT uq_users_email UNIQUE (email)",
      "CONSTRAINT fk_users_team_id FOREIGN KEY (team_id) REFERENCES teams (id)",
    )}\nCREATE INDEX idx_users_team_id ON users (team_id);`,
  },
];

export const abbrevFaults: readonly AbbrevFault[] = [
  { abbreviation: "users>id:uuid", error: "An abbreviation starts with table: and the table's name.", at: 0 },
  { abbreviation: "table:>id:uuid", error: "The table needs a name.", at: 6 },
  { abbreviation: "table:users", error: "A table needs columns after >, as in table:users>id:uuid.", at: 11 },
  { abbreviation: "table:users>", error: "A column or a group goes here.", at: 12 },
  { abbreviation: "table:users>id:uuid+", error: "A column or a group goes here.", at: 20 },
  { abbreviation: "table:users>id", error: "No group is named id. A column needs a type, as in id:uuid.", at: 12 },
  { abbreviation: "table:users>id:", error: "A type goes here.", at: 15 },
  { abbreviation: "table:users>total:numeric(10", error: "The type's size needs a closing parenthesis.", at: 28 },
  { abbreviation: "table:users>name:varchar(x)", error: "A type's size is digits, as in varchar(80) or numeric(10,2).", at: 25 },
  { abbreviation: "table:users>id:uuid.primary", error: "No modifier is named primary. The modifiers are pk, required, unique, index and ref.", at: 20 },
  { abbreviation: "table:users>id:uuid.", error: "A modifier goes after the dot: pk, required, unique, index or ref.", at: 20 },
  { abbreviation: "table:users>team_id:bigint.ref", error: "A reference names a table, as in ref(teams) or ref(teams.id).", at: 30 },
  { abbreviation: "table:users>team_id:bigint.ref()", error: "A reference names a table, as in ref(teams) or ref(teams.id).", at: 31 },
  { abbreviation: "table:users>team_id:bigint.ref(teams.)", error: "A reference names a table, as in ref(teams) or ref(teams.id).", at: 37 },
  { abbreviation: "table:users>team_id:bigint.ref(teams", error: "The reference needs a closing parenthesis.", at: 36 },
  { abbreviation: "table:users>id:uuid+id:text", error: "The column id is here twice.", at: 20 },
  { abbreviation: "table:users>id:uuid!", error: "This character does not belong in an abbreviation.", at: 19 },
];
