# Database driver spike

Throwaway. It answers M27.1's question: PostgresNIO, or a client written on Network.framework and CryptoKit?

The pick is the hand-written client, by the owner's approval on 2026-11-07, with no numbers for PostgresNIO. Auto mode refused that build twice, once after the owner approved it, because it fetches and compiles code from GitHub, and I did not try another way round. So this is not the comparison the box asked for, and the box stays `[!]`. The client below met every check on its own, and it adds no dependency.

To run it, start a local PostgreSQL 18 on port 54329 with TLS on, with a user `spike` whose password is in `PW`, then:

```sh
swiftc -O -swift-version 5 -parse-as-library spikes/db-driver/main.swift -o build/db-driver/run
PW=... build/db-driver/run
```

## Result for the hand-written client

| Check, against PostgreSQL 18.6 on this Mac | Reading |
| --- | --- |
| Lines | 257, in one file, with connection, TLS, login and queries |
| Binary | 173,792 bytes for the whole program |
| Peak footprint | 4.4 MB, running a login and a 1,000-row read |
| New dependencies | None. It links Network.framework and CryptoKit, which ship with macOS |
| TLS | TLS 1.3. `pg_stat_ssl` reported `t`, `TLSv1.3` for the connection |
| Plain connection | Works when asked for, and `pg_stat_ssl` reported `f` |
| SCRAM-SHA-256 login | Works, and the client checks the server's signature |
| Wrong password | `password authentication failed for user "spike"`, exit 1 |
| Connect and log in | 13 ms with TLS, 11 ms without |
| Read 1,000 rows | 2.6 ms |
| A bad query | `relation "nowhere" does not exist`, and the connection reads on afterwards |

`PostgresNIO`: not measured.

## What the spike taught

- **PostgreSQL starts TLS on a socket already open.** The client sends `SSLRequest` in plain text and reads one byte. Network.framework cannot begin TLS on a connection in progress, which looked like the end of this approach. An `NWProtocolFramer` placed under TLS sends the request, reads the byte, and only then marks itself ready, so TLS starts on the same socket.
- **CryptoKit has no PBKDF2.** SCRAM needs it, and one block of HMAC-SHA-256 in a loop is all it takes here.
- **The spike accepts any certificate, and the real driver must not.** It uses a self-signed test certificate. M27.8 has to verify by default.
- **A crash loses buffered output.** My first run printed nothing and exited 133, because a byte-order mistake trapped before stdout flushed. Check the exit status, not the output.
- **`unix_socket_directories` hits the same 104-byte limit** as M29's agent socket, so a test server under a long temp path must turn it off.

## Left out on purpose

Prepared statements, binary formats, cancel, `statement_timeout`, MD5 login and connection pooling. M27.8 needs cancel and the timeout, and a query that returns many rows should stop at the row cap, not at the end.

## MySQL, M27.9

M27.9 starts with the same question for MySQL, and gets the same answer. MySQLNIO was not measured, for the reason PostgresNIO was not: fetching and compiling a package from GitHub is the build auto mode refused. The hand-written client below adds no dependency and met every check against MySQL 26.10 on this Mac.

| Check, against MySQL 26.10.0 on this Mac | Reading |
| --- | --- |
| Lines | 965, in `MySQLProtocol.swift` 300, `MySQLDriver.swift` 380, `MySQLScript.swift` 153 and `MySQLWire.swift` 132, on the 262-line `DatabaseSocket.swift` it shares with PostgreSQL |
| Code | 128,912 bytes of arm64 machine code in the four files' Release objects, 626,550 with their Swift metadata and constants |
| New dependencies | None. Network.framework and CryptoKit, as for PostgreSQL |
| TLS | TLS 1.3, read from `Ssl_version`, with the certificate checked against `make db-test`'s own authority |
| Sign-in | `caching_sha2_password`. The first sign-in after the server starts sends the whole password over TLS, as that plugin asks, and later ones answer the scramble. `mysql_native_password` and `sha256_password` are written, and no server here used them |
| MariaDB | Not run. The driver reads `tx_read_only` and `max_statement_time` on a MariaDB server, from its greeting, and no MariaDB server is on this Mac |
| Wrong password | `Access denied for user 'margin'@'127.0.0.1' (using password: YES)` |
| Live tests | 31 in `AppDatabaseTests/MySQLDriverTests.swift`, M27.8's cases and MySQL's own |

What MySQL taught:

- **MySQL's server speaks first.** It sends its greeting in plain text, and the client asks for TLS after reading it. The framer under TLS reads the greeting into a box its options carry, sends SSLRequest, and marks itself ready, so the driver reads the greeting the framer kept. `NWProtocolFramer.Instance.options` is what lets the two share it.
- **A procedure can lift every hold at once.** `SET SESSION TRANSACTION READ WRITE; COMMIT; DELETE` inside one stored procedure wrote through a read-only session and a read-only transaction, before any check could run. A read-only run refuses CALL, EXECUTE and `/*! */` code for that reason.
- **A killed SLEEP() is not an error.** MySQL answers it with 1, so the driver checks whether it stopped a run even when the run looks whole.
