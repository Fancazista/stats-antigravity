# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |
| `< 0.1.0` | No |

## Reporting a vulnerability

Do not open a public issue for security vulnerabilities.

Report vulnerabilities privately through GitHub Security Advisories at:
https://github.com/Fancazista/stats-antigravity/security/advisories/new

Include:

- Affected version or commit.
- Reproduction steps or proof of concept.
- Expected impact.

Maintainers will acknowledge valid reports and coordinate a fix before public disclosure.

## Local-only architecture and data handling

- The MCP server `dist/mcp-server.js` runs locally over stdio and opens no TCP listening ports.
- Transcripts, prompts, session records, file paths, and local usage analytics never leave your machine.
- The only outbound HTTPS requests fetch public model pricing catalogs. The server caches responses in SQLite for 24 hours with a 10-second timeout per source:
  - `https://openrouter.ai/api/v1/models`
  - `https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json`
- Strict allowlists limit what the server parses and returns:
  - The parser reads daemon metadata from `daemon/hub_*.json` with an allowlist of only `lsVersion` and `pid`. It ignores authentication and `csrfToken` fields.
  - Aggregate views, summaries, telemetry, and reliability payloads exclude prompt text, raw shell command arguments, and message bodies.
  - The app-only `app_get_turn_full` tool sets `visibility: ['app']`. It reads one local step entry for the in-app detail drawer and never sends it off the machine.
- The server stores indexed data in `index.db` and manual pricing overrides in `pricing-overrides.json` under `~/.gemini/antigravity/plugin_data/stats-antigravity` by default. Use `--data-dir` or `STATS_ANTIGRAVITY_DATA_DIR` to change that path.
