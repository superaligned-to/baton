# AGENTS.md

baton is a TypeScript library for enforcing dependencies between existing tool handlers.

See [README.md](README.md) for installation and the quick start. See the [API reference](docs/reference.md) for MCP integration and challenges.

## Working on baton

- Run `pnpm install --frozen-lockfile`, then `pnpm check`.
- Keep the core free of runtime dependencies. Only the optional Zod adapter uses the application's Zod 4 peer.
- Keep published files limited to `dist`, `README.md`, `LICENSE`, and `package.json`.
- Write no comments, including suppression directives. Use names and tests to explain behavior.
- Separate logical code blocks, methods, and test phases with blank lines. Keep production source modules at or under 500 non-blank lines, and keep runtime coverage at 100%.
- Target Node 22.9+. Tokens begin with `bt1`.
- Use explicit public types; avoid `any`, unchecked casts, and non-null assertions.
- Delete code orphaned by a change. Update `README.md` and `CHANGELOG.md` when the public API changes.
- Keep application servers and tool registration intact; baton wraps handlers.
- Keep secrets in environment variables. Host applications check current state and guard against duplicate side effects.

Biome checks TypeScript and JSON; markdownlint checks Markdown. Repository tests check package contents, source module size, documentation links, and YAML files.

## Releasing

1. Start from a clean `main`. Update `package.json` with `npm version patch --no-git-tag-version` (or `minor` / `major`).
2. Add a dated `## X.Y.Z - YYYY-MM-DD` entry to `CHANGELOG.md` and run `pnpm check`.
3. Commit and push, then create and push the matching annotated `vX.Y.Z` tag.

`release.yml` publishes via npm trusted publishing (`next` for prereleases, `latest` for stable releases).
