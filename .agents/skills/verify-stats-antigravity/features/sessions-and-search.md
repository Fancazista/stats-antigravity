# Sessions and search

Sessions lists paginated session records with sorting by last activity, tokens, cost, turns, or errors, plus filter chips and full-text search backed by `conversations_fts` with automatic SQL `LIKE` fallback.

## Sub-features

- `sessions-paginate` returns pages bounded by `offset` and `limit` with a maximum of `500`.
- `sessions-sort` sorts by `lastEventAt`, `tokens`, `cost`, `turns`, or `errors` in `asc` or `desc` order.
- `sessions-filter` filters by `surface`, `projectId`, `model`, `sessionKind`, `includeSubagents`, `includeSideQuestions`, `hasErrors`, `onlyUnread`, and `onlyActive`.
- `sessions-search` uses FTS5 with `searchMode: "fts"` when `conversations_fts` exists and falls back to SQL `LIKE` with `searchMode: "like"` otherwise.

## How to get to it (user POV)

- Open `Stats` and select the `Sessions` tab.
- Type in `Search sessions`, which debounces for 250 ms. Click `Clear search` to reset search text.
- Toggle `Subagents`, `Side questions`, `Errors only`, or `Unread`, or pick a `source`, model, or project from the filter bar.
- Change sort field in the top toolbar dropdown (`Date`, `Turns`, `Tokens`, `Cost`, `Errors`) or table column headers (`Date`, `Turns`, `Tokens`, `Cost`), and use pagination controls at the bottom of the table.

## Driving it with MCP stdio

Preconditions:

- `dist/mcp-server.js` is running against a seeded fixture from `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`.
- `open_stats` has completed initial indexing.

- **List all sessions.** Call `app_list_sessions` with `{}`. Expect `total === 3`, `searchMode === 'none'`, and sessions `verify-sess-root`, `verify-sess-sub`, and `verify-sess-sq`.
- **Search with FTS.** Call `app_list_sessions` with `{ "filter": { "search": "verifyuniqueftsphrase" } }`. Expect `searchMode === 'fts'`, `total === 1`, and `sessions[0].id === 'verify-sess-root'`.
- **Filter errors only.** Call `app_list_sessions` with `{ "filter": { "hasErrors": true }, "sort": "errors", "sortDir": "desc" }`. Expect `total === 1` and `sessions[0].id === 'verify-sess-root'`.
- **Check pagination bounds.** Call `app_list_sessions` with `{ "limit": 2, "offset": 0 }`. Expect `sessions.length === 2` and `total === 3`.
- **Check invalid limit rejection.** Call `app_list_sessions` with `{ "limit": 501 }`. Expect tool input validation error.
- **Proof.** Run `bun run verify:mcp` and confirm `privacyLeakDetected: false` across `app_list_sessions` for `csrfToken`, prompt text, command arguments, and message body sentinels.

## Gotchas

- `sessions.preview` from `conversation_summaries.db` is returned by `app_list_sessions` for UI display. `app_export_report` has no `sessions` export scope, so `preview` is never exported.
- `MAX_SESSIONS_LIMIT` is `500` in `contract.ts`, where Zod rejects values above `500`. In `core`, the constant is named `MAX_LIMIT` and clamps to `[1, MAX_LIMIT]`.
- When testing SQL `LIKE` fallback, ensure neither `antigravityDir` nor `antigravityCliDir` has a readable `conversations_fts` table (empty non-alphanumeric search strings return `searchMode: "fts"` before checking table existence).
- `plannerTurns` counts only `event_kind = 'planner'`, not checkpoint rows.
