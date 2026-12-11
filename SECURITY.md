# Security policy

## Supported versions

Align has no stable release yet. Security fixes land on the default branch and in the next tagged
release; older builds are not patched.

## Reporting a vulnerability

Please do **not** open a public issue, discussion or pull request for a security problem.

Report it privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability** (GitHub private vulnerability reporting). Include:

- the affected commit or release and your OS / architecture;
- which component is involved (desktop app, Host process, agent runtime, CLI, site);
- steps to reproduce, and what an attacker gains.

We aim to acknowledge a report within 7 days and to agree on a disclosure date with you once the
issue is confirmed.

## Scope notes

Align runs entirely on the user's machine and drives CLI agents (Claude Code, Codex, OpenCode and
others) that the user installed and signed in to. Reports are especially welcome for:

- the local Host / engine IPC and loopback endpoints (`127.0.0.1`) — authentication, origin checks,
  token handling;
- anything that writes outside per-run directories, or into a user's global CLI configuration
  (`~/.claude`, `~/.codex`, `~/.config/opencode`);
- secret redaction in logs, run records and the `.work/` project files;
- the personal-app sandbox (`window.alignApp`, iframe isolation) and plugin import;
- Electron hardening (fuses, preload bridge, content-security policy).

Vulnerabilities in a third-party CLI itself should be reported to that CLI's vendor. Vulnerabilities
in vendored code under `third_party/` may also need to go upstream; tell us and we will coordinate.
