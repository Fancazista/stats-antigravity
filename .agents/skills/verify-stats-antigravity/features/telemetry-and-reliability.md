# Telemetry and reliability

Telemetry and reliability combines workflow signals and reliability metrics. Workflow signals include MCP servers, shell executable tokens, file extensions, skills read, planning tools, subagent spawns, thinking character counts, media MIME types, and parallel turns. Reliability metrics include error categories, non-zero exit codes, latencies, truncation counts, daemon versions, and crash logs.

## Sub-features

- `telemetry-workflow` aggregates tool usage from allowlisted fields only: `toolName`, executable name, `bypassSandbox`, `isDaemon`, file extension, MCP server and tool names, skill folder name, `subagentType`, and `subagentModel`.
- `reliability-errors` separates non-exit errors in `totalErrors` from non-zero shell exit codes in `nonZeroExitCount`, and tracks `field` versus `regex` exit code sources.
- `reliability-latency` reports user-to-planner P50 and P95, step P50 and P95, active session median and P95, and idle gap count.
- `reliability-daemon` reads only `lsVersion` and `pid` from `daemon/hub_*.json` and counts `crashes/crash_*.log`.

## How to get to it (user POV)

- Open `Stats` and select the `Telemetry` tab.
- Review the `Workflow` summary strip showing `Avg tools per turn`, `Parallel turns`, `Sandbox bypasses`, and `Daemon commands`, plus the chip list (`MCP servers`), tables (`File extensions`, `Subagent spawns`, `Thinking by model`), and bar charts (`Command executables`, `Skills read`, `Media types`, `Planning tools`).
- Scroll to reliability sections for error categories, exit code breakdown, latency percentiles, truncated events, daemon versions, and crash count.
- Change controls in the top filter bar to scope both sections together.

## Driving it with MCP stdio

Preconditions:

- `dist/mcp-server.js` is running against a seeded fixture from `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`.
- `open_stats` has completed initial indexing.

- **Fetch telemetry.** Call `app_get_telemetry` with `{}`. Expect `mcpServers` containing `github` with `list_issues`, `commandExecutables` containing `git` with no raw arguments, `bypassSandboxCount === 1`, `fileExtensions` containing `.md` and `.ts`, `skillsRead` containing `verify-demo`, `subagentSpawns` containing `poteto-agent`, and `mediaByType` containing `image/png`.
- **Fetch reliability.** Call `app_get_reliability` with `{}`. Expect `totalErrors === 1`, `nonZeroExitCount === 1`, `exitCodes` containing code `2` with `fieldCount === 1`, `truncatedEvents === 1`, `daemonVersions` containing version `2.43.1`, and `crashCount === 1`.
- **Confirm privacy allowlist.** Verify serialized responses for both calls contain neither `VERIFY_FAKE_CSRF_SENTINEL_9f8e7d` nor `VERIFY_FAKE_CMD_ARG_SENTINEL_g7h8i9`.
- **Proof.** Run `bun run verify:mcp` and inspect `checks.mcpServers`, `checks.commandExecutables`, `checks.totalErrors`, `checks.nonZeroExitCount`, `checks.daemonVersions`, `checks.crashCount`, and `checks.privacyLeakDetected` in `.agents/skills/verify-stats-antigravity/artifacts/<run-id>/summary.json`. Note `mcp-driver.ts` checks summary lengths and top values rather than every granular field listed above.

## Gotchas

- `exit_code` rows belong in `nonZeroExitCount` and `exitCodes`, not in `totalErrors`, though `errorsByCategory` still includes `exit_code` rows under the `{totalErrors} total` card subtitle.
- `daemon/hub_*.json` may store `csrfToken` and authentication fields. Always seed a fake token and assert it never appears in `app_get_reliability` or exports.
- Command executables strip directory paths, quotes, leading PowerShell `&` and `.` call operators, environment prefixes, and `.exe`, `.cmd`, and `.bat` suffixes. They also lowercase the basename and enforce `SAFE_EXEC_RE`. Raw flags and arguments must never be stored.
- Passing `filter` scopes telemetry turns and tool calls. In `reliability.ts`, `filter.model` filters `errorRows` by matching `sessionIds`, so non-matching-model errors in those sessions remain included. `latency` and `truncatedEvents` read from `sessions` rows. `daemonVersions` and `crashCount` reflect host daemon files under `antigravityDir`.
