# Overview and filters

Overview displays aggregated session, turn, token, error, non-zero exit, active duration, API-equivalent cost, cache savings, unattributed and checkpoint sentinel buckets, daily charts, model and tool breakdowns, activity heatmap, and source splits (`thinkingChars`, `mediaCount`, `indexedAt`, `indexDurationMs`) under the active filter bar.

## Sub-features

- `overview-open` opens Stats with `open_stats`, triggers incremental indexing, and returns the initial overview payload.
- `overview-filters` narrows metrics by date range using `7d`, `30d`, `90d`, or `All`, plus `source`, model, project, search text, `Subagents`, `Side questions`, `Errors only`, and `Unread`.
- `overview-buckets` separates unattributed tokens, checkpoint tokens, and unpriced models in cost calculations without inventing API rates for sentinel or unknown models (known models still fall back to `tier-stripped` and `SEED_PRICES`).
- `overview-reindex` runs incremental or full reindex through `app_reindex` and returns refreshed overview totals.

## How to get to it (user POV)

- Open `Stats` from the Antigravity global sidebar using the `global` entrypoint or from the side pane using the `aux_pane` entrypoint.
- Select the `Overview` tab inside Stats.
- Adjust the top filter bar controls: `Date range`, `Filter by source`, `Filter by model`, `Filter by project`, `Search sessions`, `Subagents`, `Side questions`, `Errors only`, `Unread`, and `Reset`.
- Choose `Reindex` in the header bar to refresh the SQLite index from disk.

## Driving it with MCP stdio

Preconditions:

- `dist/app.html` and `dist/mcp-server.js` are built with `bun run build`.
- A disposable fixture is seeded with `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`. It contains 3 sessions across root, subagent, and side question plus a fresh `pricing_meta.last_success_at` timestamp.
- Doctor checks pass with `scripts/mcp-driver.ts`.

- **Open dashboard.** Call `open_stats` with `{}`. Expect `structuredContent.totalSessions === 3`, `totalTurns > 0`, `pricingStatus.isStale === false`, and no privacy sentinels in the response.
- **Fetch overview.** Call `app_get_overview` with `{}`. Expect `parseToolOutput('app_get_overview', structuredContent)` to pass, `unattributedTokens > 0`, `checkpointTokens > 0`, and `cost.unpricedModels` to include `verify-unpriced-model` while excluding `__unattributed__` and `__checkpoint__`.
- **Apply filter.** Call `app_get_overview` with `{ "filter": { "includeSubagents": false, "includeSideQuestions": false } }`. Expect `totalSessions === 1`. Call `app_list_sessions` with the same filter to confirm the sole session is `verify-sess-root`.
- **Run reindex.** Call `app_reindex` with `{ "full": false }`. Expect text beginning with `Reindexed` and `structuredContent.totalSessions === 3`. Confirm a follow-up `app_get_overview` returns the same counts.
- **Proof.** Run `bun run verify:mcp` and inspect `summary.checks` in `.agents/skills/verify-stats-antigravity/artifacts/<run-id>/summary.json` for `totalSessions`, `unattributedTokens`, `checkpointTokens`, `unpricedModels`, `pricingIsStale`, and `reindexTotalSessions`. Note `mcp-driver.ts` does not exercise the filtered overview call or assert sentinel IDs are absent from `cost.unpricedModels`.

## Gotchas

- `open_stats` may return a compacted payload for large histories. Call `app_get_overview` when asserting full breakdowns.
- Internal tool parameter and field names use `surface`, while user-facing labels read `source`.
- `__unattributed__` and `__checkpoint__` are never counted as unpriced API models and must stay unpriced.
- If `pricing_meta.last_success_at` is missing or stale, `open_stats`, `app_get_overview`, and `app_reindex` trigger a background HTTPS pricing fetch.
