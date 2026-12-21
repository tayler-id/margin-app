---
title: Database connections
section: SQL and databases
order: 3
summary: Connect PostgreSQL, MySQL and SQLite databases, run a note's SQL safely, and import or compare schemas.
---

# Database connections

Margin can run the [SQL in a note](schema-blocks.md) against a database you set up. Connections are read-only until you allow writes, the database itself enforces that, and nothing runs until you ask. A statement never runs when a note opens, from the preview, or from an [AI reply](ai.md#review-a-proposal).

## Add a connection

1. Press ⌘, and choose [**Databases**](settings.md#databases).
2. Click **Add Connection…**.
3. Fill in the sheet:

| Field | What to put in it |
| --- | --- |
| Name | The name your notes use, such as `staging`. A note names this, never the server. |
| Engine | PostgreSQL, MySQL or SQLite. |
| File | SQLite only. The database file, typed or picked with **Choose…**. |
| Host | The server's address, such as `db.example.com`, or `localhost`. |
| Port | Leave it empty for the engine's usual port, which shows in grey. |
| Database | The database's name on the server. |
| User | The user Margin signs in as. A read-only role is safest. |
| Password | Kept in your Mac's Keychain, never in a file. Editing a connection shows Saved. |
| SSH host | PostgreSQL and MySQL only. Leave it empty to connect directly. See [Connect through an SSH host](#connect-through-an-ssh-host). |
| Environment | Development, Test or Production. It decides how a write is confirmed. |
| Allow writes | Off for every new connection. See [Allow writes](#allow-writes). |

4. Click **Test**. Margin connects, says what it found, or says why it could not connect.
5. Click **Save**.

You can edit or remove a connection from the same pane. Margin asks before it removes one, since its password goes with it.

Margin keeps the list of connections in its [Application Support folder](privacy.md#where-margin-keeps-its-files), without passwords. Each password lives in the macOS Keychain.

## Name a connection in a note

Add `connection:` to the note's [front matter](properties-and-bases.md#edit-a-notes-properties):

```yaml
---
connection: staging
---
```

The name works only with connections set up on this Mac, so a note you share carries no server details. If no connection has that name, Margin says "No connection named staging on this Mac."

## Run a query

Put the caret in a ` ```sql ` block and press ⇧⌘↩, or click Run in the block.

Results appear under the block and never go into the file. Margin shows at most 1,000 rows and stops a query after 30 seconds. Press Esc to cancel a query that is running.

You can take the results with you:

- Insert as Table puts the rows in the note as a [Markdown table](tables.md), in one step of undo.
- Copy as CSV copies them. Margin puts an apostrophe before a value a spreadsheet would run as a formula.

## Connections start read only

A new connection is read-only, and the database itself enforces it. On a read-only connection Margin also refuses statements that could write outside a table, such as PostgreSQL's `COPY` to a file and `DO` blocks, and MySQL's `INTO OUTFILE` and stored procedure calls.

A read-only database role with no rights to the server's files is the only full lock. Margin's holds stop writes through its own session.

## Allow writes

Each connection has an environment and a switch for writes.

| Environment | Writes at first | Before a write runs |
| --- | --- | --- |
| Development | Off | A sheet names the target, the operation and its effects |
| Test | Off | The same sheet, every time |
| Production | Off, and the switch warns you | The same sheet, and you type the connection's name |

With writes on, Margin shows the sheet before any statement it judges to be a write, or cannot name. A run you did not confirm in the sheet opens the connection read-only anyway. A confirmed write runs one statement at a time, and Margin rolls back a transaction left open.

## Connect securely

Margin requires an encrypted connection to PostgreSQL and MySQL unless the host is `localhost`, an address in `127.0.0.0/8`, or `::1`. It checks the server's certificate against your Mac's trust settings, and refuses a server that turns encryption off. PostgreSQL signs in with SCRAM-SHA-256 only. Margin refuses a sign-in method that would send your password unprotected, and says why.

## Connect through an SSH host

Some databases take connections only from another machine, often called a bastion or a jump host. Name that machine in **SSH host**, and Margin reaches the database through it.

1. In Terminal, run `ssh` to the host once, so your Mac knows its key and you know your own key works.
2. In the connection sheet, type the host in **SSH host** as you typed it after `ssh`: a host, a name from your `~/.ssh/config`, or `user@host`. Add `:port` when its port is not 22.
3. In **Host**, type the database's address as the SSH host reaches it. For a database on the SSH host itself, that is `localhost`.
4. Click **Test**.

Margin runs your Mac's own `ssh` for the connection, with your SSH config, keys and agent, and stops it when the connection closes. Margin keeps no SSH key and no SSH password. It cannot ask for a passphrase, so a key that has one must be in your agent or your Keychain. When `ssh` fails, Margin shows what it said.

Encryption follows the rule in [Connect securely](#connect-securely), read from the SSH host's side. A database on the SSH host itself is reached over SSH alone. Any other database must offer TLS, and Margin checks its certificate against the name in **Host**.

## Import a schema from a database

Put the caret where the schema should go, press ⇧⌘P and choose Import Schema. Margin reads the connection's tables, constraints and indexes, read-only, and proposes them as one ` ```sql ` block below the caret. Only Accept changes the note.

A MySQL schema arrives as MySQL writes it, with backtick names, `AUTO_INCREMENT` and its keys inside each table. Add `sql: mysql` to the note's front matter so the check reads it as MySQL, and Margin says so when the note lacks it.

## Compare a note with the database

Press ⇧⌘P and choose Compare with Database. Margin reads the connection's schema and lists, above the note, each table, column and index the note declares that the server lacks, and each column whose type differs. A table only the server has is listed apart, since a note may hold part of a schema. Choose a row to select that text in the note. A MySQL server's keys inside each table count as its indexes. Add `sql: mysql` to the note so its own keys count the same way.

## Read table sizes and plans

For Read Table Sizes, Run Plan and Run Plan with ANALYZE, see [Review SQL](schema-review.md#read-sizes-and-plans-from-a-database).

## See also

- [SQL schema blocks](schema-blocks.md), to write the schema a connection is compared with
- [Review SQL](schema-review.md), to read table sizes and live plans into Review
- [Privacy and network use](privacy.md), for every connection Margin makes
