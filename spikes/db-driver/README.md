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
