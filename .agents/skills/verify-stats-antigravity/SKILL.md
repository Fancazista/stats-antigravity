---
name: verify-stats-antigravity
description: "Verify the stats-antigravity MCP server and bundled dashboard resource over MCP stdio using an isolated fixture. Use when changing MCP tools, contract schemas, indexing, pricing, privacy allowlists, or UI bundling."
---

# Verify stats-antigravity

This skill runs the built `dist/mcp-server.js` MCP server over stdio against a disposable Antigravity fixture. It checks tool contracts, `ui://stats/app.html` output, seeded analytics counts, privacy allowlists, and offline pricing cache behavior. The MCP stdio interface is the primary automated check. Visual rendering and host CSS variable binding inside the live Antigravity sidebar and side pane require separate manual or browser-host checks.

## Launch

Build the UI bundle and the MCP server bundle from the repository root first.

```powershell
bun run build
```

Both `dist/app.html` and `dist/mcp-server.js` must exist before running checks. Launch one server process per run using `StdioClientTransport` in `scripts/mcp-driver.ts` with isolated flags:

```text
bun dist/mcp-server.js --antigravity-dir=<run>/antigravity --data-dir=<run>/data
```

Unset these environment variables in the spawned child process so local user telemetry and overrides never mix into the run:

- `ANTIGRAVITY_CLI_HOME`
- `ANTIGRAVITY_CONFIG_DIR`
- `STATS_ANTIGRAVITY_DATA_DIR`
- `STATS_APP_HTML`

The server is ready when `client.connect(transport)` completes the MCP `initialize` handshake and stderr prints `[stats-antigravity] MCP server running on stdio`.

To isolate concurrent runs, give each run its own `mkdtempSync` directory containing `<run>/antigravity`, `<run>/antigravity-cli`, `<run>/config`, and `<run>/data`. The server opens no TCP ports.

## Doctor

At startup, `scripts/mcp-driver.ts` runs three read-only checks:

1. The `initialize` handshake succeeds.
2. `tools/list` returns exactly 15 tools matching `TOOL_NAMES` in `packages/mcp-server/src/contract.ts`.
3. `resources/read` for `ui://stats/app.html` returns non-empty HTML and does not contain the fallback marker `Stats UI not built`.

If any check fails, rebuild with `bun run build` and rerun `bun run verify:mcp`.

## Drive

The automated script `scripts/mcp-driver.ts` uses `Client` and `StdioClientTransport` from `@modelcontextprotocol/sdk` to drive `dist/mcp-server.js`. It validates every response with `parseToolOutput` from `packages/mcp-server/src/contract.ts`.

```powershell
bun run verify:mcp
```

`scripts/mcp-driver.ts` calls `open_stats`, `app_get_overview`, `app_list_sessions`, `app_get_projects`, `app_get_telemetry`, `app_get_reliability`, `app_get_pricing_status`, and `app_reindex`. It checks expected counts, unpriced buckets, and sentinel buckets, and confirms `pricingStatus.isStale === false` with no outbound HTTPS requests. It also scans serialized responses to confirm fake `csrfToken`, prompt text, raw shell command arguments, and message body sentinels never leak.

Note that `open_stats` advertises `global` and `aux_pane` entrypoints under `com.google.antigravity/ui`. `scripts/mcp-driver.ts` does not spawn the Antigravity app WebView host. Host theming with `--color-background-*`, `--color-text-*`, `--color-border-*`, `--color-ring-*`, and `--font-sans`, along with tab clicks, drawers, and file downloads, runs inside that WebView host. Check the rendered UI inside the live Antigravity host when changing layout or CSS variables.

See [`features/README.md`](./features/README.md) for all six mapped user-facing features.

## Evidence

Proof artifacts are written to:

```text
.agents/skills/verify-stats-antigravity/artifacts/<run-id>/summary.json
```

`.gitignore` excludes `.agents/skills/verify-*/artifacts/`. Never commit artifacts.

Proof standards:

- Exercise real `dist/mcp-server.js` over stdio, not direct `StatsStore` imports or mocked handlers.
- Record doctor results including tool count, tool names, `ui://stats/app.html` byte length, and fallback flag alongside tool assertions and privacy sentinel results.
- Verify offline pricing freshness with `pricingIsStale: false` by seeding `pricing_cache` and `pricing_meta` before launch instead of relying on outbound HTTPS.
- Confirm the `summary.json` artifact still exists after teardown and scratch directory deletion.

## Cleanup

`mcp-driver.ts` runs cleanup in `finally` on both pass and failure:

1. Closes the MCP `Client` and `StdioClientTransport`.
2. Sends `SIGTERM` only to the spawned `transport.pid`. Never kill processes by name such as `bun`.
3. Deletes the disposable `<run>/` directory created with `mkdtempSync`.
4. Preserves `.agents/skills/verify-stats-antigravity/artifacts/<run-id>/summary.json`.

## Helpers

- `scripts/seed-fixture.ts` seeds an isolated Antigravity directory containing `transcript.jsonl`, `transcript_full.jsonl`, `conversation_summaries.db` with `conversations_fts`, project registry JSON, an `annotations/*.pbtxt` side-question link, `subagents/*.json`, `messages/*.json`, `chapter_titles/*.pb`, `daemon/hub_9001.json` with a fake `csrfToken`, `crashes/*.log`, and fresh `pricing_cache` and `pricing_meta` tables. Run it standalone:

```powershell
bun .agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts <run-dir>
```

- `scripts/mcp-driver.ts` creates a temporary run directory, calls `seedFixture`, spawns `dist/mcp-server.js`, executes Doctor checks, drives the MCP tools, checks privacy sentinels, writes `artifacts/<run-id>/summary.json`, kills its own child PID, and deletes the temporary run directory. Run it with:

```powershell
bun run verify:mcp
```
