# Multica daemon source (unmodified)

This directory pins [Multica](https://github.com/multica-ai/multica) at commit
`49aeaac259a17c95465cab7f9924a63d52951a42`: the `server/` Go module without `server/ee/`
(separately licensed and not distributed), plus the upstream `LICENSE` and `NOTICE`.

Align builds `./cmd/multica` from here **without changes** and runs `multica daemon start
--foreground` with Align's Host acting as the server. Every file is byte-identical to upstream;
`ORIGIN.json` records the SHA-256 of each one and `CHANGES.md` records that there are no changes.
Only this README, `CHANGES.md` and `ORIGIN.json` are Align additions.

The **Multica License** (Part I additional conditions plus the incorporated Apache License 2.0
text) applies to this copy and to the built binary. It is distributed with the app under
`licenses/multica-daemon/`. Go module dependencies are not vendored: they are resolved from
`server/go.sum`, which pins their hashes.

The older slice at `../96607680f9739d932ffd29d63b87285804153b14/` (used by `align-engine`) is a
separate pin and is independent of this one.
