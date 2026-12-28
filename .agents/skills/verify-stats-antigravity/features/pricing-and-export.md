# Pricing and export

Pricing and export shows catalog freshness and per-model rate resolution across override, dynamic catalog (provider-prefixed aliases are materialized as `direct` matches), tier-stripped match, seed, and unpriced states. It saves local USD per 1 million token overrides, refreshes dynamic catalogs, and exports privacy-safe JSON or CSV rollups across six scopes.

## Sub-features

- `pricing-status` inspects catalog size, last attempt and success timestamps, source, error, time-to-live hours, staleness, and per-model resolutions.
- `pricing-override` persists local per-model overrides to `<data-dir>/pricing-overrides.json` and updates cost calculations.
- `pricing-refresh` force-refreshes remote catalogs from OpenRouter and LiteLLM through `app_refresh_prices`.
- `export-report` generates JSON or CSV content for `overview`, `projects`, `models`, `daily`, `telemetry`, or `reliability` without prompt text, preview text, raw command arguments, message bodies, or daemon tokens.

## How to get to it (user POV)

- Open `Stats` and select the `Pricing` tab. A dot marks when real unpriced models are present.
- Click the `Override` or `Edit` button in the `Action` column to edit and save a USD per 1 million token override. Sentinel rows show `Not priced` with no button.
- Click `Refresh prices` in the header bar to pull updated remote pricing catalogs.
- Choose an export scope from `Overview`, `Projects`, `Models`, `Daily usage`, `Telemetry`, or `Reliability`, then click `Export JSON` or `Export CSV`.

## Driving it with MCP stdio

Preconditions:

- `dist/mcp-server.js` is running against a seeded fixture from `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`.
- `pricing_cache` and `pricing_meta` are seeded fresh so `isStale === false`.
- `open_stats` (or `app_reindex`) has completed initial indexing so `sessions` and `turn_events` are populated before calling `app_get_pricing_status`.

- **Check pricing status.** Call `app_get_pricing_status` with `{}`. Expect `catalogSize >= 1`, `lastSource === 'openrouter'`, `isStale === false`, and `verify-unpriced-model` resolved as `status: 'unpriced'`.
- **Save price override.** Call `app_set_price_override` with `{ "canonicalId": "verify-unpriced-model", "inputPer1MUsd": 2, "cacheReadPer1MUsd": 0.2, "outputPer1MUsd": 8 }`. Expect updated status where `verify-unpriced-model` has `resolution.status === 'exact'`, `resolution.matchedVia === 'direct'`, and `resolution.price.source === 'override'`, and follow up with `app_get_overview` to confirm `cost.unpricedModels` no longer lists `verify-unpriced-model`.
- **Export report.** Call `app_export_report` with `{ "format": "json", "scope": "overview" }` and `{ "format": "csv", "scope": "models" }`. Expect filenames `stats-antigravity-overview.json` and `stats-antigravity-models.csv`, valid JSON parsing, and zero privacy sentinels for `csrfToken`, prompt, preview, command argument, and message body.
- **Proof.** Run `bun run verify:mcp` and confirm `pricingCatalogSize`, `pricingIsStale: false`, and `pricingLastSource: 'openrouter'` in `summary.json`.

## Gotchas

- Never invoke `app_refresh_prices` in offline verification runs because it makes live HTTPS requests to OpenRouter and LiteLLM.
- Negative override rates and blank `canonicalId` values fail Zod validation before reaching disk.
- Saving an override mutates `<data-dir>/pricing-overrides.json`. Always run against a disposable `<run>/data` directory so real user overrides are untouched.
- File download triggers using `Blob` and an anchor click in `packages/ui/src/hooks/useDashboardData.ts` (`handleExportReport`) happen inside the Antigravity WebView host, so MCP stdio does not exercise them.
