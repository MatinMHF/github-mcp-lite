# Security Policy

## Supported Versions

This project is young and does not yet maintain multiple release branches.
Security fixes are applied to the latest released version only.

| Version | Supported |
| --- | --- |
| latest (`main`) | ✅ |
| older releases | ❌ |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for a security vulnerability.

Instead, report it privately by [opening a draft security
advisory](../../security/advisories/new) on this repository. That report is
visible only to the maintainer. Please include:

- A description of the vulnerability and its potential impact
- Steps to reproduce it (a minimal repro is very helpful)
- Any suggested mitigation, if you have one

You should receive an acknowledgment within a few days. Once a fix is
available, we'll coordinate on disclosure timing with you before any public
write-up.

## Scope and known considerations

`github-mcp-lite` is a thin wrapper around the GitHub REST API that runs
locally and holds a Personal Access Token in its process environment. Keep in
mind:

- The token is read once at startup from `GITHUB_PERSONAL_ACCESS_TOKEN` /
  `GITHUB_TOKEN` and is never logged or written to disk by this project.
- `commit_files`, `commit_directory`, `delete_repository` and
  `github_request` are destructive operations (annotated
  `destructiveHint: true`) — a well-behaved MCP client should confirm with
  the user before invoking them, but this server does not enforce that
  itself, since MCP servers are not expected to.
- `github_request` is a deliberate escape hatch: it forwards an arbitrary
  path and verb to `api.github.com` with the configured token, so it can
  reach anything the token can reach. Request paths are validated to begin
  with a single `/`, which prevents an absolute or protocol-relative path
  from redirecting the bearer token to another host. A way around that
  validation is a vulnerability — please report it.
- Because every tool makes real network calls to `api.github.com`
  (`openWorldHint: true`), only run this server with a token scoped to the
  minimum permissions you need (`repo`, plus `delete_repo` only if you use
  `delete_repository`). Note that on a classic PAT the `repo` scope also
  grants `repo:status`, `repo_deployment`, `public_repo`, `repo:invite` and
  `security_events`, which cannot be unticked individually.
- This project does not sandbox or rate-limit calls; it trusts the MCP
  client and the model driving it. Don't point it at a token with access to
  repositories you don't want an AI agent to be able to modify or delete.

If you find a way to make this server do something beyond what its
documented tools describe (e.g. leak the token, escape its intended scope,
or act on a repository without an explicit tool call), that's a vulnerability
worth reporting.
