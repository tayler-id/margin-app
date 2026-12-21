# age test vectors

102 of the C2SP CCTV age test vectors, from `age/testdata` at commit
`b88c4b206254ac543df240097e0f1fcc6a664821` (2026-11-01) of github.com/C2SP/CCTV, for `AgeTests`
(M42.2). The ones for passphrases (`scrypt`) and the post-quantum recipient (`hybrid`) are left out,
since Margin's codec reads X25519 recipients alone.

Each file is a header of `key: value` lines, an empty line, then an age file, compressed with zlib when
the header says `compressed: zlib`. See the upstream README, `age/README.md` in the same repository.

The vectors are available under the Zero-Clause BSD, CC0 1.0 or Unlicense license, at the user's
choice, and may be copied without attribution. Copyright (c) 2022 The age Authors.
