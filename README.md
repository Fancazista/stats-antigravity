<p align="center">
  <img src="assets/logo.svg" alt="stats-antigravity logo" width="64" height="64" />
</p>

# stats-antigravity

stats-antigravity tracks local Antigravity sessions, projects, tokens, telemetry, and estimated API cost using OpenRouter and LiteLLM catalogs, bundled seed prices, and manual overrides.

It runs as a local MCP App plugin over stdio with a dashboard across five views: Overview, Projects, Sessions, Telemetry, and Pricing.

## Prerequisites

This plugin requires [Bun](https://bun.sh) because it uses `bun:sqlite` and `Bun.hash`. See the [Bun installation guide](https://bun.sh/docs/installation).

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

## Install

Install from GitHub with no build step because the repository includes committed `dist/mcp-server.js` and `dist/app.html` files:

```sh
agy plugin install https://github.com/Fancazista/stats-antigravity
```

For a local checkout:

```sh
agy plugin install ./stats-antigravity
agy plugin validate --strict .
agy plugin list
```

## Usage

Open Stats from any of these entrypoints:

- The global or sidebar Stats entrypoint.
- The `aux_pane` side pane Stats entrypoint.
- The `open_stats` MCP tool, which accepts an optional `filter` object.

Inside the dashboard, you can filter by date range, surface, project, model, subagents, side questions, errors, unread status, or search text. You can also inspect session and project detail drawers, set manual model price overrides, and export filtered reports as JSON or CSV.

## Configuration

Override defaults with CLI flags or environment variables:

| CLI flag | Environment variable | Default |
| --- | --- | --- |
| `--data-dir` | `STATS_ANTIGRAVITY_DATA_DIR` | `~/.gemini/antigravity/plugin_data/stats-antigravity` |
| `--antigravity-dir` | `ANTIGRAVITY_HOME` | `~/.gemini/antigravity` |
| `--ui-html` | `STATS_APP_HTML` | Auto-resolved `dist/app.html` |

Use `ANTIGRAVITY_CLI_HOME` and `ANTIGRAVITY_CONFIG_DIR` to override sibling paths.

## Privacy and network

- All indexing and analytics run locally over MCP stdio with no listening TCP ports.
- No transcripts, prompts, or local session data leave your machine.
- The only outbound HTTPS requests fetch public model pricing catalogs. The server caches responses in SQLite for 24 hours with a 10-second timeout per source:
  - `https://openrouter.ai/api/v1/models`
  - `https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json`
- Daemon hub parsing uses an allowlist that reads only `lsVersion` and `pid`. It ignores authentication and `csrfToken` fields.
- Aggregate tools omit prompt text, raw shell command arguments, and message bodies. The app-only `app_get_turn_full` tool sets `visibility: ['app']` and reads one local step entry for the in-app drawer without sending it off the machine.
- Pricing resolves in this order: manual overrides in `pricing-overrides.json`, cached catalogs with OpenRouter ahead of LiteLLM for matching canonical IDs, bundled seed prices, and unpriced buckets.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and security details.

## Development

Workspaces:

- `packages/core`
- `packages/mcp-server`
- `packages/ui`

Scripts:

```sh
bun run typecheck       # Type-check all workspaces
bun test                # Run unit and property-based tests
bun run build           # Build dist/app.html and dist/mcp-server.js
bun run check           # Run typecheck, test, and build
bun run verify:mcp      # Verify dist/mcp-server.js over MCP stdio
bun run verify:formal   # Run tla-ts incremental sync model check
bun run verify:release  # Run release checks
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Citation

If you reference this project, see [CITATION.cff](CITATION.cff).

## License

[MIT](LICENSE) © 2026 Samuele Lucariello
