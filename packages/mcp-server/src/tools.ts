import { McpServer, type ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SessionsQuery, StatsStore } from '@stats-antigravity/core';
import {
  TOOL_NAMES,
  exportFormatSchema,
  exportScopeSchema,
  listSessionsInputSchema,
  priceOverrideInputSchema,
  statsFilterSchema,
  toStatsFilter,
  type ToolName,
  type ToolOutputMap,
} from './contract.ts';
import { compactOverviewForTrajectory, formatCount, formatOverviewSummary } from './format.ts';
import { logError } from './log.ts';

export const APP_URI = 'ui://stats/app.html';

const ENTRYPOINT_TOOL_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'global', title: 'Stats' },
      { type: 'aux_pane', title: 'Stats' },
    ],
  },
} as const;

const APP_ONLY_TOOL_META = {
  ui: { visibility: ['app'] },
} as const;

type ToolOutcome<T extends object> =
  | { text: string; data: T }
  | { isError: true; text: string };

function asStructuredContent<T extends object>(value: T): Record<string, unknown> {
  return value as unknown as Record<string, unknown>;
}

function toolError(action: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  logError(`${action} failed:`, err);
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `${action} failed: ${message}` }],
  };
}

function registerTypedTool<K extends ToolName, InputShape extends z.ZodRawShape>(
  server: McpServer,
  name: K,
  config: {
    title: string;
    description: string;
    inputSchema: InputShape;
    _meta?: Record<string, unknown>;
  },
  handler: (
    args: z.output<z.ZodObject<InputShape>>,
  ) => ToolOutcome<ToolOutputMap[K]> | Promise<ToolOutcome<ToolOutputMap[K]>>,
): void {
  const callback = async (args: unknown) => {
    try {
      const outcome = await handler(args as z.output<z.ZodObject<InputShape>>);
      if ('isError' in outcome) {
        return {
          isError: true as const,
          content: [{ type: 'text' as const, text: outcome.text }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: outcome.text }],
        structuredContent: asStructuredContent(outcome.data),
      };
    } catch (err) {
      return toolError(name, err);
    }
  };
  server.registerTool(
    name,
    { ...config, _meta: config._meta ?? APP_ONLY_TOOL_META },
    callback as unknown as ToolCallback<InputShape>,
  );
}

export function registerTools(
  server: McpServer,
  store: StatsStore,
  triggerBackgroundRefresh: (isStale: boolean) => void,
): void {
  registerTypedTool(
    server,
    TOOL_NAMES.open_stats,
    {
      title: 'Stats',
      description:
        'Open the Antigravity Stats dashboard with local sessions, tokens, tool usage, and API-equivalent cost.',
      inputSchema: { filter: statsFilterSchema.optional() },
      _meta: ENTRYPOINT_TOOL_META,
    },
    ({ filter }) => {
      store.sync();
      const overview = store.getOverview(toStatsFilter(filter));
      triggerBackgroundRefresh(overview.pricingStatus.isStale);
      return {
        text: formatOverviewSummary(overview),
        data: compactOverviewForTrajectory(overview),
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_overview,
    {
      title: 'Get Stats Overview',
      description: 'App-only: fetch filtered overview analytics.',
      inputSchema: { filter: statsFilterSchema.optional() },
    },
    ({ filter }) => {
      const overview = store.getOverview(toStatsFilter(filter));
      triggerBackgroundRefresh(overview.pricingStatus.isStale);
      return {
        text: formatOverviewSummary(overview),
        data: overview,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_list_sessions,
    {
      title: 'List Sessions',
      description: 'App-only: query paginated session records.',
      inputSchema: listSessionsInputSchema.shape,
    },
    ({ filter, sort, sortDir, offset, limit }) => {
      const query: SessionsQuery = {};
      const parsedFilter = toStatsFilter(filter);
      if (parsedFilter !== undefined) query.filter = parsedFilter;
      if (sort !== undefined) query.sort = sort;
      if (sortDir !== undefined) query.sortDir = sortDir;
      if (offset !== undefined) query.offset = offset;
      if (limit !== undefined) query.limit = limit;

      const result = store.listSessions(query);
      return {
        text: `Returned ${result.sessions.length} of ${result.total} sessions.`,
        data: result,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_session_detail,
    {
      title: 'Get Session Detail',
      description: 'App-only: fetch turn-level breakdown and subagents for one session.',
      inputSchema: { conversationId: z.string().min(1) },
    },
    ({ conversationId }) => {
      const detail = store.getSessionDetail(conversationId);
      if (!detail) {
        return { isError: true, text: `Session not found: ${conversationId}` };
      }
      return {
        text: `${detail.session.title || detail.session.id}: ${detail.turns.length} turns, ${detail.subagents.length} subagents.`,
        data: detail,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_projects,
    {
      title: 'Get Projects',
      description: 'App-only: fetch per-project analytics summaries.',
      inputSchema: { filter: statsFilterSchema.optional() },
    },
    ({ filter }) => {
      const result = store.getProjects(toStatsFilter(filter));
      return {
        text: `Returned ${result.totalProjects} projects.`,
        data: result,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_project_detail,
    {
      title: 'Get Project Detail',
      description: 'App-only: fetch detailed analytics for one project.',
      inputSchema: {
        projectId: z.string().min(1),
        filter: statsFilterSchema.optional(),
      },
    },
    ({ projectId, filter }) => {
      const detail = store.getProjectDetail(projectId, toStatsFilter(filter));
      if (!detail) {
        return { isError: true, text: `Project not found: ${projectId}` };
      }
      return {
        text: `${detail.project.name}: ${formatCount(detail.project.sessions)} sessions, ${formatCount(detail.project.turns)} turns.`,
        data: detail,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_telemetry,
    {
      title: 'Get Telemetry',
      description: 'App-only: fetch MCP, shell, file extension, skill, and subagent telemetry.',
      inputSchema: { filter: statsFilterSchema.optional() },
    },
    ({ filter }) => {
      const telemetry = store.getTelemetry(toStatsFilter(filter));
      return {
        text: `Telemetry: ${telemetry.mcpServers.length} MCP servers, ${telemetry.commandExecutables.length} executables, ${telemetry.skillsRead.length} skills.`,
        data: telemetry,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_reliability,
    {
      title: 'Get Reliability',
      description: 'App-only: fetch error categories, exit codes, latencies, and daemon versions.',
      inputSchema: { filter: statsFilterSchema.optional() },
    },
    ({ filter }) => {
      const reliability = store.getReliability(toStatsFilter(filter));
      return {
        text: `Reliability: ${formatCount(reliability.totalErrors)} errors, ${formatCount(reliability.nonZeroExitCount)} non-zero exits, ${formatCount(reliability.crashCount)} crashes.`,
        data: reliability,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_session_extras,
    {
      title: 'Get Session Extras',
      description: 'App-only: fetch artifacts, chapters, logs, and agent messages for one session.',
      inputSchema: { conversationId: z.string().min(1) },
    },
    ({ conversationId }) => {
      const extras = store.getSessionExtras(conversationId);
      if (!extras) {
        return { isError: true, text: `Session not found: ${conversationId}` };
      }
      return {
        text: `${conversationId}: ${extras.artifacts.length} artifacts, ${extras.chapters.length} chapters, ${extras.messageEdges.length} message edges.`,
        data: extras,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_turn_full,
    {
      title: 'Get Full Turn',
      description: 'App-only: fetch raw transcript entry for one session step.',
      inputSchema: {
        conversationId: z.string().min(1),
        stepIndex: z.number().int().nonnegative(),
      },
    },
    ({ conversationId, stepIndex }) => {
      const turn = store.getTurnFull(conversationId, stepIndex);
      return {
        text: turn.found
          ? `Turn ${stepIndex} for ${conversationId} (source: ${turn.source}).`
          : `Turn ${stepIndex} not found for ${conversationId}.`,
        data: turn,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_export_report,
    {
      title: 'Export Report',
      description: 'App-only: export filtered analytics report as JSON or CSV.',
      inputSchema: {
        format: exportFormatSchema,
        scope: exportScopeSchema,
        filter: statsFilterSchema.optional(),
      },
    },
    ({ format, scope, filter }) => {
      const parsedFilter = toStatsFilter(filter);
      const report = store.exportReport(
        parsedFilter !== undefined
          ? { format, scope, filter: parsedFilter }
          : { format, scope },
      );
      return {
        text: `Exported ${report.scope} as ${report.format.toUpperCase()} (${report.filename}, ${Buffer.byteLength(report.content, 'utf8')} bytes).`,
        data: report,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_get_pricing_status,
    {
      title: 'Get Pricing Status',
      description: 'App-only: inspect model pricing resolution and catalog freshness.',
      inputSchema: {},
    },
    () => {
      const status = store.getPricingStatus();
      return {
        text: `Pricing catalog: ${status.catalogSize} models (stale: ${status.isStale}).`,
        data: status,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_refresh_prices,
    {
      title: 'Refresh Prices',
      description: 'App-only: force-refresh dynamic model pricing catalog.',
      inputSchema: {},
    },
    async () => {
      const status = await store.refreshPrices({ force: true });
      return {
        text: `Pricing refreshed: ${status.catalogSize} models (source: ${status.lastSource ?? 'none'}).`,
        data: status,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_set_price_override,
    {
      title: 'Set Price Override',
      description: 'App-only: save a per-model USD per 1M token pricing override.',
      inputSchema: priceOverrideInputSchema.shape,
    },
    (input) => {
      const status = store.setPriceOverride(input);
      return {
        text: `Saved price override for ${input.canonicalId}.`,
        data: status,
      };
    },
  );

  registerTypedTool(
    server,
    TOOL_NAMES.app_reindex,
    {
      title: 'Reindex Stats',
      description: 'App-only: run incremental or full reindex and return refreshed overview.',
      inputSchema: { full: z.boolean().optional() },
    },
    ({ full }) => {
      const syncResult = store.sync(full !== undefined ? { full } : undefined);
      const overview = store.getOverview();
      triggerBackgroundRefresh(overview.pricingStatus.isStale);
      return {
        text: `Reindexed ${syncResult.scanned} scanned, ${syncResult.updated} updated, ${syncResult.removed} removed in ${syncResult.durationMs}ms.\n${formatOverviewSummary(overview)}`,
        data: overview,
      };
    },
  );
}
