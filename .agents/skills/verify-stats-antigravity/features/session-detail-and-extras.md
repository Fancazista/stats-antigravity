# Session detail and extras

Session detail opens a drawer for one session with per-turn metrics (API also returns per-turn `latencyMs`, while the drawer shows session-level `activeMs`, `wallMs`, and `idleGapCount`), a flat direct-child subagent list, linked side questions, brain artifacts, chapter titles, agent message edges, and on-demand raw turn inspection from `transcript_full.jsonl` with fallback to `transcript.jsonl`.

## Sub-features

- `detail-turns` returns session metadata and ordered turn events with tokens, cost, resolution, latency, tools, errors, and truncation counts.
- `detail-children` lists spawned subagents with role, nesting depth, and alive or killed state, plus side questions linked from `annotations/*.pbtxt`.
- `extras-bundle` returns artifacts, task logs, step output count, uploaded file count, decoded protobuf chapters, message graph edges, and `hasFullTranscript`.
- `turn-full` fetches raw JSON for one `(conversationId, stepIndex)` pair. It prefers `transcript_full.jsonl` over `transcript.jsonl`.

## How to get to it (user POV)

- Open `Stats`, go to `Sessions` or the `Projects` drawer, and click a session row to open the session detail drawer.
- Switch between `Turns`, `Subagents`, `Chapters`, and `Artifacts` drawer tabs.
- Click `Inspect` on a turn row with `truncatedCount > 0` to load its raw transcript payload on demand (click `Hide` to collapse). Non-truncated turns do not show an `Inspect` button.
- Click a subagent or side question entry inside the drawer to open that child session.

## Driving it with MCP stdio

Preconditions:

- `dist/mcp-server.js` is running against a seeded fixture from `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`.
- `open_stats` has completed initial indexing.

- **Load session detail.** Call `app_get_session_detail` with `{ "conversationId": "verify-sess-root" }`. Expect `turns.length === 3` for planner, unattributed, and checkpoint turns. Also expect `subagents` length `1` with `role === 'Fixture Worker'` and `subagentState === 'alive'`, and `sideQuestions` length `1` with `title === 'Verify side question'`.
- **Load session extras.** Call `app_get_session_extras` with `{ "conversationId": "verify-sess-root" }`. Expect `artifacts` containing `verify-report.md`, `taskLogCount === 1`, `uploadedFileCount === 1`, `chapters` containing `Initial verification pass`, `messageEdges` length `1` without the message body sentinel, and `hasFullTranscript === true`.
- **Load full turn from `transcript_full.jsonl`.** Call `app_get_turn_full` with `{ "conversationId": "verify-sess-root", "stepIndex": 1 }`. Expect `found === true`, `source === 'transcript_full'`, and `raw.full_turn_marker === 'verify-full-transcript-hit'`.
- **Verify fallback and missing turn.** Call `app_get_turn_full` with `stepIndex: 4` and expect `source === 'transcript'`. Call it with `stepIndex: 999` and expect `found === false`, `source === 'none'`, and `raw === null`.
- **Verify missing session error.** Call `app_get_session_detail` and `app_get_session_extras` with `{ "conversationId": "missing-session-id" }`. Expect `isError === true`.

## Gotchas

- `app_get_turn_full` returns raw transcript content for the requested step on demand. Do not assert prompt-sentinel absence on `app_get_turn_full` if the step itself holds prompt text, and do not write raw turn payloads to committed artifacts.
- `app_get_session_extras` must never expose `content` from `.system_generated/messages/*.json`. It exposes only graph edges with `sender`, `recipient`, `priority`, `sourceTool`, and `count`.
- `scripts/mcp-driver.ts` does not call detail, extras, or full-turn tools by default. Call them when touching drawers, annotations, subagents, chapters, or `transcript_full` resolution.
- Check `activeMs` exclusions against the idle gap threshold when adding transcript rows with large timestamp jumps.
