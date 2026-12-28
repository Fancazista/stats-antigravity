# Contributing

## Prerequisites

Install [Bun](https://bun.sh). This project requires Bun because it uses `bun:sqlite` and `Bun.hash`. See the [Bun installation guide](https://bun.sh/docs/installation).

- macOS or Linux:

  ```sh
  curl -fsSL https://bun.sh/install | bash
  ```

- Windows with PowerShell:

  ```powershell
  powershell -c "irm bun.sh/install.ps1 | iex"
  ```

Verify the install:

```sh
bun --version
```

## Workspace layout

- `packages/core` holds the indexer, SQLite store, pricing resolution, source parsers, and query and export logic.
- `packages/mcp-server` holds the stdio MCP server, CLI parsing, Zod contracts, and bundled HTML loader.
- `packages/ui` holds the React and Vite single-file dashboard bundled into `dist/app.html`.
- `dist/` holds the committed release artifacts `mcp-server.js` and `app.html` for zero-build installs.

## Setup

```sh
bun install
```

## Commands

| Command | Purpose |
| --- | --- |
| `bun run typecheck` | Type-check `core`, `mcp-server`, and `ui` with `tsc --noEmit` |
| `bun test` | Run unit and property-based tests |
| `bun run build` | Build `dist/app.html` and `dist/mcp-server.js` |
| `bun run check` | Run `typecheck`, `test`, and `build` |
| `bun run verify:mcp` | Test `dist/mcp-server.js` over MCP stdio against an isolated fixture |
| `bun run verify:formal` | Run the `tla-ts` incremental sync model check |
| `bun run verify:release` | Run the release verification script |

To validate the plugin manifest and layout with Antigravity CLI:

```sh
agy plugin validate --strict .
```

## Change guidelines

- Rebuild and commit `dist/mcp-server.js` and `dist/app.html` whenever runtime, contract, or UI code changes.
- When editing `packages/core/src/indexer/sync.ts`, `transcript-io.ts`, or `schema.ts`, run `bun run verify:formal` and `bun test packages/core/src/indexer/indexer-property.test.ts`.
- When changing MCP tools, contracts, pricing, privacy allowlists, or UI code, run `bun run verify:mcp` after `bun run build`.
- Never commit SQLite databases such as `*.db`, `*.db-shm`, or `*.db-wal`, or files under `.agents/skills/verify-*/artifacts/`.
- Keep diffs focused. Avoid unrelated edits and follow existing TypeScript and workspace conventions.

## Reporting security issues

See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
