import type { App as McpApp } from '@modelcontextprotocol/ext-apps';
import {
  asModelId,
  type SessionSurface,
  type StatsFilter,
} from '@stats-antigravity/core/types';
import { type DatePreset, localDayDaysAgo } from '../format';

export type ToolCallResult = Awaited<ReturnType<McpApp['callServerTool']>>;

export interface FilterValues {
  datePreset: DatePreset;
  surface: SessionSurface | 'all';
  model: string;
  projectId: string;
  includeSubagents: boolean;
  includeSideQuestions: boolean;
  hasErrors: boolean;
  onlyUnread: boolean;
  search: string;
}

export function extractToolError(res: ToolCallResult): string {
  const block = res.content?.find((b) => b.type === 'text');
  const text = block && 'text' in block ? block.text : undefined;
  return text?.trim() || 'Server tool returned an error.';
}

export function extractStructured(res: ToolCallResult): unknown {
  if (res.structuredContent !== undefined && res.structuredContent !== null) {
    return res.structuredContent;
  }
  const block = res.content?.find((b) => b.type === 'text');
  const text = block && 'text' in block ? block.text : undefined;
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function callServerTool(
  app: McpApp | null,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!app) {
    throw new Error('MCP App host is not connected.');
  }
  const caps = app.getHostCapabilities();
  if (caps && !caps.serverTools) {
    throw new Error('Host does not expose serverTools capability.');
  }
  const result = await app.callServerTool({
    name,
    arguments: args,
  });
  if (result.isError) {
    throw new Error(extractToolError(result));
  }
  return extractStructured(result);
}

export function buildFilter(opts: FilterValues): StatsFilter {
  const filter: StatsFilter = {
    tzOffsetMinutes: new Date().getTimezoneOffset(),
    includeSubagents: opts.includeSubagents,
    includeSideQuestions: opts.includeSideQuestions,
  };
  switch (opts.datePreset) {
    case '7d':
      filter.from = localDayDaysAgo(6);
      break;
    case '30d':
      filter.from = localDayDaysAgo(29);
      break;
    case '90d':
      filter.from = localDayDaysAgo(89);
      break;
    case 'all':
      break;
    default: {
      const _exhaustive: never = opts.datePreset;
      return _exhaustive;
    }
  }
  if (opts.surface !== 'all') {
    filter.surface = [opts.surface];
  }
  if (opts.model) {
    filter.model = [asModelId(opts.model)];
  }
  if (opts.projectId) {
    filter.projectId = [opts.projectId];
  }
  if (opts.hasErrors) {
    filter.hasErrors = true;
  }
  if (opts.onlyUnread) {
    filter.onlyUnread = true;
  }
  const trimmed = opts.search.trim();
  if (trimmed) {
    filter.search = trimmed;
  }
  return filter;
}

export function hasActiveFilterValues(opts: FilterValues): boolean {
  return (
    opts.datePreset !== 'all' ||
    opts.surface !== 'all' ||
    Boolean(opts.model) ||
    Boolean(opts.projectId) ||
    !opts.includeSubagents ||
    !opts.includeSideQuestions ||
    opts.hasErrors ||
    opts.onlyUnread ||
    Boolean(opts.search.trim())
  );
}
