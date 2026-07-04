# Contributing to github-mcp-lite

Thanks for considering a contribution. This project is intentionally small —
a single-file MCP server — so the bar for changes is "does this keep it
simple and correct," not "does this add options."

## Before you start

For anything beyond a trivial fix (typo, small bug), please open an issue
first to discuss the change. This avoids wasted effort on pull requests that
don't fit the project's scope.

## Development setup

```bash
git clone https://github.com/MatinMHF/github-mcp-lite.git
cd github-mcp-lite
npm install
```

Run the server directly to sanity-check it starts:

```bash
GITHUB_PERSONAL_ACCESS_TOKEN=ghp_xxx node index.js
```

Since it's an MCP stdio server, the practical way to test a change end-to-end
is to register it with an MCP client (see the README's Usage section) and
exercise each tool you touched — `get_authenticated_user`, `create_repository`,
`commit_files`, `create_release`, `delete_repository` — against a disposable
test repository. There is currently no automated test suite; describe what
you tested manually in your pull request.

## Code style

- No build step, no TypeScript — plain modern Node.js (`type: module`).
- Keep `index.js` a single file unless a change genuinely requires splitting it.
- Match the existing style: minimal comments (only where the *why* isn't
  obvious from the code), Zod schemas for tool inputs, small helper functions
  (`gh()`, `textResult()`) rather than new abstractions.
- Don't add configuration flags, dependencies, or tools speculatively — this
  project stays lean on purpose.

## Submitting a pull request

1. Fork the repo and create a branch from `main`.
2. Make your change, keeping the diff focused on one thing.
3. Describe what you tested (see above) in the PR description.
4. Open the PR against `main`. Fill in the pull request template.

## Reporting bugs / requesting features

Use the issue templates under **Issues → New Issue**. Include enough detail
to reproduce a bug (Node version, OS, the exact tool call and error) or to
evaluate a feature request (the use case it unblocks).

## Security issues

Do not open a public issue for a security vulnerability — see
[SECURITY.md](SECURITY.md) for how to report it privately.

## Code of Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). By
participating, you agree to uphold it.
