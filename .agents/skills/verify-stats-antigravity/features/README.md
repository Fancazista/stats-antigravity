# Stats verification map

This directory is the maintained source for verifying the user-facing behavior of `stats-antigravity`. Read this index before driving the app, then open the matching feature file.

## Baseline preconditions

- Run `bun run build` so `dist/app.html` and `dist/mcp-server.js` reflect the current checkout.
- Seed a disposable fixture directory with `bun .agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts <run-dir>`.
- Launch `dist/mcp-server.js` with `--antigravity-dir=<run-dir>/antigravity` and `--data-dir=<run-dir>/data`.
- Unset `ANTIGRAVITY_CLI_HOME`, `ANTIGRAVITY_CONFIG_DIR`, `STATS_ANTIGRAVITY_DATA_DIR`, and `STATS_APP_HTML` in the child environment.
- Confirm Doctor checks pass for `initialize`, 15 tools from `tools/list`, and `ui://stats/app.html` without `Stats UI not built`.
- Keep `pricing_meta.last_success_at` fresh with `seed-fixture.ts` so verification never calls outbound HTTPS.

## Driving conventions

- Drive real MCP stdio calls against `dist/mcp-server.js` using `scripts/mcp-driver.ts` or `@modelcontextprotocol/sdk`.
- Validate every tool `structuredContent` payload with `parseToolOutput` from `packages/mcp-server/src/contract.ts`.
- Scan serialized tool responses for the fake sentinels defined in `seed-fixture.ts`: `csrfToken`, prompt text, command arguments, and message body.
- Use `source` for user-facing session origins in copy and documentation. Internal schema identifiers remain `surface`.
- Preserve proof artifacts under `.agents/skills/verify-stats-antigravity/artifacts/<run-id>/` after cleanup.

## Proof and skip reporting

- Record tool inputs, validated assertions, and resulting counts in `summary.json`, not only exit code `0`.
- Verify side effects such as `app_reindex` or `app_set_price_override` with a follow-up read call such as `app_get_overview` or `app_get_pricing_status`.
- Report unreachable host UI paths such as Antigravity WebView theme tokens, DOM clicks, and file download triggers as unverified by MCP stdio rather than claiming they passed through an RPC call.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing user-visible behavior, followed by four H2 sections in this order:

1. `Sub-features`
2. `How to get to it (user POV)`
3. `Driving it with MCP stdio`
4. `Gotchas`

## Features

- [Overview and filters](./overview-and-filters.md) covers opening Stats, KPI totals, sentinel and unpriced buckets, daily, model, and heatmap rollups, filter controls, and reindexing.
- [Projects](./projects.md) covers project rollup summaries, registry matching, environment splits, and the project detail drawer.
- [Sessions and search](./sessions-and-search.md) covers paginated session listings, sorting, boolean and facet filters, and FTS or LIKE search.
- [Session detail and extras](./session-detail-and-extras.md) covers turn timelines, subagents, side questions, artifacts, chapters, message edges, and on-demand full turn inspection.
- [Telemetry and reliability](./telemetry-and-reliability.md) covers MCP servers, command executables, file extensions, skills, errors, exit codes, latencies, daemon versions, and crashes.
- [Pricing and export](./pricing-and-export.md) covers pricing catalog status, offline freshness, manual rate overrides, forced refresh, and privacy-safe JSON and CSV exports.
