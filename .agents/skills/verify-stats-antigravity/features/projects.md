# Projects

Projects groups sessions by resolved project registry JSON (`hasSidecar` recorded optionally), CLI workspace path, or outside-project fallback. It shows per-project session splits, token totals, cache hit rate, API-equivalent cost, errors, and environment breakdowns in a detail drawer.

## Sub-features

- `projects-list` returns summary rows for every project matching the active filter bar.
- `projects-sort` reorders rows client-side by `Tokens`, `API cost`, `Sessions`, `Turns`, `Cache rate`, `Errors`, `Last active`, or `Name`.
- `projects-detail` loads daily series, model and tool breakdowns, environment splits, and top sessions for one project.
- `projects-missing` returns an MCP error when querying an unknown `projectId`.

## How to get to it (user POV)

- Open `Stats` and select the `Projects` tab.
- Click a sortable table column header (`Project`, `Sessions`, `Turns`, `Tokens`, `Cache`, `Errors`, or `API cost`) or choose a sort field from the dropdown (`Tokens`, `API cost`, `Sessions`, `Turns`, `Cache rate`, `Errors`, `Last active`, or `Name`). The `Source` column is not sortable.
- Select a project row to open the project detail drawer, then click a session inside `Top sessions` to inspect that session.

## Driving it with MCP stdio

Preconditions:

- `dist/mcp-server.js` is running against a seeded fixture from `.agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts`.
- `open_stats` has completed initial indexing.

- **List projects.** Call `app_get_projects` with `{}`. Expect `totalProjects === 1` and `projects[0].id === 'proj-verify-alpha'` with `name === 'Verify Alpha'`, `sessions === 3`, `rootSessions === 1`, `subagentSessions === 1`, and `environments` containing `wt-verify`.
- **Inspect project detail.** Call `app_get_project_detail` with `{ "projectId": "proj-verify-alpha" }`. Expect `project.id === 'proj-verify-alpha'`, `environments` listing both `default` and `wt-verify`, and `topSessions` containing 3 sessions.
- **Verify missing project handling.** Call `app_get_project_detail` with `{ "projectId": "missing-project-id" }`. Expect `isError === true` and text `Project not found: missing-project-id`.
- **Proof.** Run `bun run verify:mcp` and confirm `checks.projects === 1` in `summary.json`, alongside `parseToolOutput` validation for `app_get_projects`.

## Gotchas

- `scripts/mcp-driver.ts` exercises `app_get_projects` only. Call `app_get_project_detail` when modifying registry resolution, environment grouping, or drawer queries.
- Side questions inherit their parent session project when their own summary row lacks one.
- Project sorting runs in `ProjectsTab.tsx` in the React UI, so MCP stdio checks row contents rather than UI sort controls.
- `app_get_project_detail` accepts an optional `filter`. Passing filters that exclude all sessions or turns returns `isError: true` with `Project not found: <projectId>`, because buckets are built only from filtered turn rows.
