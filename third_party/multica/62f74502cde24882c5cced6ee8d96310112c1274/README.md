# Multica daemon source (unmodified)

This directory pins [Multica](https://github.com/multica-ai/multica) at commit
`62f74502cde24882c5cced6ee8d96310112c1274`: the `server/` Go module without `server/ee/`
(separately licensed and not distributed), plus the upstream `LICENSE` and `NOTICE`.

This copy is never edited. Align builds `./cmd/multica` from a staged copy with the build-time
patch set recorded in `../PATCHES.md` and runs `multica daemon start
--foreground` with Align's Host acting as the server. Every file is byte-identical to upstream;
`ORIGIN.json` records the SHA-256 of each one and `CHANGES.md` records that there are no changes.
Only this README, `CHANGES.md` and `ORIGIN.json` are Align additions.

The **Multica License** (Part I additional conditions plus the incorporated Apache License 2.0
text) applies to this copy and to the built binary. It is distributed with the app under
`licenses/multica-daemon/`. Go module dependencies are not vendored: they are resolved from
`server/go.sum`, which pins their hashes.
