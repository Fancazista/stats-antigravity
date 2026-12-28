export const SESSION_SURFACES = ['app', 'cli', 'ide', 'unknown'] as const;
export const SESSION_KINDS = ['root', 'subagent', 'side_question'] as const;
export const SESSION_SORT_FIELDS = ['lastEventAt', 'tokens', 'cost', 'turns', 'errors'] as const;
export const SORT_DIRS = ['asc', 'desc'] as const;
export const EXPORT_FORMATS = ['json', 'csv'] as const;
export const EXPORT_SCOPES = [
  'overview',
  'projects',
  'models',
  'daily',
  'telemetry',
  'reliability',
] as const;
export const PRICE_SOURCES = ['override', 'openrouter', 'litellm', 'seed'] as const;
export const ERROR_CATEGORIES = [
  'planner',
  'tool_not_found',
  'tool_permission',
  'tool_other',
  'error_message',
  'exit_code',
  'canceled',
  'invalid',
] as const;
export const EXIT_CODE_SOURCES = ['field', 'regex'] as const;

export type SessionSurface = (typeof SESSION_SURFACES)[number];
export type SessionKind = (typeof SESSION_KINDS)[number];
export type SessionSortField = (typeof SESSION_SORT_FIELDS)[number];
export type SortDir = (typeof SORT_DIRS)[number];
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type ExportScope = (typeof EXPORT_SCOPES)[number];
export type PriceSource = (typeof PRICE_SOURCES)[number];
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
export type ExitCodeSource = (typeof EXIT_CODE_SOURCES)[number];

/** Sentinel model IDs for tokens that carry no real model name and must never be priced. */
export const UNATTRIBUTED_MODEL_ID = '__unattributed__';
export const CHECKPOINT_MODEL_ID = '__checkpoint__';
export const DEFAULT_CLI_PROJECT_ID = 'default-cli-project';

const SENTINEL_MODEL_IDS = new Set<string>([UNATTRIBUTED_MODEL_ID, CHECKPOINT_MODEL_ID]);

export function isSentinelModel(modelId: string): boolean {
  return SENTINEL_MODEL_IDS.has(modelId.trim().toLowerCase());
}

export function totalTokens(usage: { input: number; cacheRead: number; output: number }): number {
  return usage.input + usage.cacheRead + usage.output;
}

export function formatCount(count: number): string {
  return Math.round(count).toLocaleString('en-US');
}

export function formatUsdMicros(micros: number, opts?: { compact?: boolean }): string {
  const usd = micros / 1_000_000;
  if (opts?.compact && usd >= 100) return `$${usd.toFixed(0)}`;
  if (usd === 0) return '$0.00';
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function modelDisplayName(modelId: string): string {
  const normalized = modelId.trim().toLowerCase();
  if (normalized === UNATTRIBUTED_MODEL_ID) return 'Unattributed';
  if (normalized === CHECKPOINT_MODEL_ID) return 'Checkpoints';
  return modelId;
}
