import {
  ERROR_CATEGORIES,
  EXIT_CODE_SOURCES,
  EXPORT_FORMATS,
  EXPORT_SCOPES,
  PRICE_SOURCES,
  SESSION_KINDS,
  SESSION_SORT_FIELDS,
  SESSION_SURFACES,
  SORT_DIRS,
} from '@stats-antigravity/core/shared';
import {
  asModelId,
  type CanonicalModelId,
  type ConversationId,
  type ExportResult,
  type FullTurnResult,
  type ModelId,
  type OverviewResult,
  type PricingStatus,
  type ProjectDetailResult,
  type ProjectsResult,
  type ReliabilityResult,
  type SessionDetailResult,
  type SessionExtrasResult,
  type SessionsResult,
  type StatsFilter,
  type TelemetryResult,
  type UsdMicros,
} from '@stats-antigravity/core/types';
import { z } from 'zod';
import pluginManifest from '../../../plugin.json';

export const APP_VERSION = pluginManifest.version;
export const MAX_SESSIONS_LIMIT = 500;

export const TOOL_NAMES = {
  open_stats: 'open_stats',
  app_get_overview: 'app_get_overview',
  app_list_sessions: 'app_list_sessions',
  app_get_session_detail: 'app_get_session_detail',
  app_get_projects: 'app_get_projects',
  app_get_project_detail: 'app_get_project_detail',
  app_get_telemetry: 'app_get_telemetry',
  app_get_reliability: 'app_get_reliability',
  app_get_session_extras: 'app_get_session_extras',
  app_get_turn_full: 'app_get_turn_full',
  app_export_report: 'app_export_report',
  app_get_pricing_status: 'app_get_pricing_status',
  app_refresh_prices: 'app_refresh_prices',
  app_set_price_override: 'app_set_price_override',
  app_reindex: 'app_reindex',
} as const;

export type ToolName = (typeof TOOL_NAMES)[keyof typeof TOOL_NAMES];

export const sessionSurfaceSchema = z.enum(SESSION_SURFACES);
export const sessionKindSchema = z.enum(SESSION_KINDS);
export const sessionSortFieldSchema = z.enum(SESSION_SORT_FIELDS);
export const sortDirSchema = z.enum(SORT_DIRS);
export const exportFormatSchema = z.enum(EXPORT_FORMATS);
export const exportScopeSchema = z.enum(EXPORT_SCOPES);
export const priceSourceSchema = z.enum(PRICE_SOURCES);
export const errorCategorySchema = z.enum(ERROR_CATEGORIES);
export const exitCodeSourceSchema = z.enum(EXIT_CODE_SOURCES);

export const statsFilterSchema = z.object({
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional(),
  tzOffsetMinutes: z.number().int().min(-840).max(840).optional(),
  surface: z.array(sessionSurfaceSchema).optional(),
  projectId: z.array(z.string()).optional(),
  model: z.array(z.string()).optional(),
  sessionKind: z.array(sessionKindSchema).optional(),
  includeSubagents: z.boolean().optional(),
  includeSideQuestions: z.boolean().optional(),
  hasErrors: z.boolean().optional(),
  onlyUnread: z.boolean().optional(),
  onlyActive: z.boolean().optional(),
  search: z.string().optional(),
});

export function toStatsFilter(raw?: z.infer<typeof statsFilterSchema>): StatsFilter | undefined {
  if (!raw) return undefined;
  const filter: StatsFilter = {};
  if (raw.from !== undefined) filter.from = raw.from;
  if (raw.to !== undefined) filter.to = raw.to;
  if (raw.tzOffsetMinutes !== undefined) filter.tzOffsetMinutes = raw.tzOffsetMinutes;
  if (raw.surface !== undefined) filter.surface = raw.surface;
  if (raw.projectId !== undefined) filter.projectId = raw.projectId;
  if (raw.model !== undefined) filter.model = raw.model.map(asModelId);
  if (raw.sessionKind !== undefined) filter.sessionKind = raw.sessionKind;
  if (raw.includeSubagents !== undefined) filter.includeSubagents = raw.includeSubagents;
  if (raw.includeSideQuestions !== undefined) {
    filter.includeSideQuestions = raw.includeSideQuestions;
  }
  if (raw.hasErrors !== undefined) filter.hasErrors = raw.hasErrors;
  if (raw.onlyUnread !== undefined) filter.onlyUnread = raw.onlyUnread;
  if (raw.onlyActive !== undefined) filter.onlyActive = raw.onlyActive;
  if (raw.search !== undefined) filter.search = raw.search;
  return filter;
}

export const listSessionsInputSchema = z.object({
  filter: statsFilterSchema.optional(),
  sort: sessionSortFieldSchema.optional(),
  sortDir: sortDirSchema.optional(),
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(MAX_SESSIONS_LIMIT).optional(),
});

export const priceOverrideInputSchema = z.object({
  canonicalId: z.string().trim().min(1),
  inputPer1MUsd: z.number().nonnegative(),
  cacheReadPer1MUsd: z.number().nonnegative(),
  outputPer1MUsd: z.number().nonnegative(),
});

const conversationIdSchema = z.string().transform((v): ConversationId => v as ConversationId);
const modelIdSchema = z.string().transform((v): ModelId => v as ModelId);
const canonicalModelIdSchema = z
  .string()
  .transform((v): CanonicalModelId => v as CanonicalModelId);
const usdMicrosSchema = z
  .number()
  .nonnegative()
  .transform((v): UsdMicros => Math.round(v) as UsdMicros);

const eventKindSchema = z.enum(['planner', 'checkpoint', 'error', 'canceled', 'invalid']);
const projectSourceSchema = z.enum(['registry', 'cli_workspace', 'outside', 'unknown']);
const subagentStateSchema = z.enum(['alive', 'killed']);
const searchModeSchema = z.enum(['none', 'fts', 'like']);
const artifactKindSchema = z.enum(['md', 'mp4', 'image', 'json', 'other']);

const tokenUsageSchema = z.object({
  input: z.number(),
  cacheRead: z.number(),
  output: z.number(),
});

const modelPriceSchema = z.object({
  canonicalId: canonicalModelIdSchema,
  inputPer1M: usdMicrosSchema,
  cacheReadPer1M: usdMicrosSchema,
  outputPer1M: usdMicrosSchema,
  source: priceSourceSchema,
  updatedAt: z.string(),
});

const priceResolutionSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('exact'),
    price: modelPriceSchema,
    matchedVia: z.enum(['direct', 'alias']),
  }),
  z.object({
    status: z.literal('fallback'),
    price: modelPriceSchema,
    reason: z.enum(['tier-stripped', 'seed']),
  }),
  z.object({
    status: z.literal('unpriced'),
    model: modelIdSchema,
  }),
]);

const costSummarySchema = z.object({
  pricedUsdMicros: usdMicrosSchema,
  cacheUsdSavedMicros: usdMicrosSchema,
  unpricedTokens: tokenUsageSchema,
  unpricedModels: z.array(modelIdSchema),
  unattributedTokens: z.number(),
  checkpointTokens: z.number(),
});

const dailyPointSchema = z.object({
  day: z.string(),
  sessions: z.number(),
  turns: z.number(),
  tokens: tokenUsageSchema,
  costMicros: usdMicrosSchema,
  errors: z.number(),
  nonZeroExits: z.number(),
});

const dailyModelPointSchema = z.object({
  day: z.string(),
  model: modelIdSchema,
  tokens: z.number(),
  costMicros: usdMicrosSchema,
});

const modelBreakdownSchema = z.object({
  model: modelIdSchema,
  turns: z.number(),
  sessions: z.number(),
  tokens: tokenUsageSchema,
  costMicros: usdMicrosSchema,
  resolution: priceResolutionSchema,
});

const toolBreakdownSchema = z.object({
  name: z.string(),
  calls: z.number(),
  sessions: z.number(),
});

const surfaceBreakdownSchema = z.object({
  surface: sessionSurfaceSchema,
  sessions: z.number(),
  turns: z.number(),
  tokens: tokenUsageSchema,
  costMicros: usdMicrosSchema,
});

const heatmapCellSchema = z.object({
  weekday: z.number(),
  hour: z.number(),
  turns: z.number(),
  tokens: z.number(),
});

const schemaBoundarySchema = z.object({
  date: z.string(),
  label: z.string(),
});

export const pricingStatusSchema = z.object({
  models: z.array(
    z.object({
      model: modelIdSchema,
      turns: z.number(),
      resolution: priceResolutionSchema,
    }),
  ),
  catalogSize: z.number(),
  lastAttemptAt: z.string().nullable(),
  lastSuccessAt: z.string().nullable(),
  lastSource: priceSourceSchema.nullable(),
  lastError: z.string().nullable(),
  ttlHours: z.number(),
  isStale: z.boolean(),
});

export const overviewResultSchema = z.object({
  totalSessions: z.number(),
  subagentSessions: z.number(),
  totalTurns: z.number(),
  totalErrors: z.number(),
  nonZeroExitCount: z.number(),
  activeMs: z.number(),
  unattributedTokens: z.number(),
  checkpointTokens: z.number(),
  thinkingChars: z.number(),
  mediaCount: z.number(),
  tokens: tokenUsageSchema,
  cacheHitRate: z.number(),
  cost: costSummarySchema,
  dateRange: z.object({
    from: z.string().nullable(),
    to: z.string().nullable(),
  }),
  daily: z.array(dailyPointSchema),
  dailyByModel: z.array(dailyModelPointSchema),
  models: z.array(modelBreakdownSchema),
  tools: z.array(toolBreakdownSchema),
  surfaces: z.array(surfaceBreakdownSchema),
  heatmap: z.array(heatmapCellSchema),
  activeDayStreak: z.number(),
  schemaBoundaries: z.array(schemaBoundarySchema),
  availableModels: z.array(modelIdSchema),
  availableProjects: z.array(z.object({ id: z.string(), name: z.string() })),
  availableSurfaces: z.array(sessionSurfaceSchema),
  pricingStatus: pricingStatusSchema,
  indexedAt: z.string(),
  indexDurationMs: z.number(),
});

const sessionRecordSchema = z.object({
  id: conversationIdSchema,
  title: z.string(),
  preview: z.string(),
  surface: sessionSurfaceSchema,
  projectId: z.string().nullable(),
  projectName: z.string(),
  normalizedWorkspace: z.string().nullable(),
  environmentName: z.string().nullable(),
  sessionKind: sessionKindSchema,
  workspaceUris: z.array(z.string()),
  parentId: conversationIdSchema.nullable(),
  spawnerId: conversationIdSchema.nullable(),
  agentName: z.string().nullable(),
  role: z.string().nullable(),
  nestingDepth: z.number(),
  spawnStepIndex: z.number().nullable(),
  subagentState: subagentStateSchema.nullable(),
  stepCount: z.number(),
  plannerTurns: z.number(),
  errorCount: z.number(),
  nonZeroExitCount: z.number(),
  firstEventAt: z.string().nullable(),
  lastEventAt: z.string(),
  lastUserInputAt: z.string().nullable(),
  lastUserViewAt: z.string().nullable(),
  activeMs: z.number(),
  wallMs: z.number(),
  idleGapCount: z.number(),
  tokens: tokenUsageSchema,
  unattributedTokens: z.number(),
  checkpointTokens: z.number(),
  thinkingChars: z.number(),
  mediaCount: z.number(),
  truncatedCount: z.number(),
  status: z.string().nullable(),
  notFullyIdle: z.boolean(),
  killed: z.boolean(),
  pinned: z.boolean(),
  archived: z.boolean(),
  hasWaitingSteps: z.boolean(),
  models: z.array(modelIdSchema),
  costMicros: usdMicrosSchema,
  unpricedTokens: tokenUsageSchema,
});

const projectSummaryRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  source: projectSourceSchema,
  sessions: z.number(),
  rootSessions: z.number(),
  subagentSessions: z.number(),
  turns: z.number(),
  errorCount: z.number(),
  nonZeroExitCount: z.number(),
  tokens: tokenUsageSchema,
  unattributedTokens: z.number(),
  checkpointTokens: z.number(),
  cacheHitRate: z.number(),
  costMicros: usdMicrosSchema,
  unpricedTokens: tokenUsageSchema,
  environments: z.array(z.string()),
  lastEventAt: z.string().nullable(),
});

export const projectsResultSchema = z.object({
  projects: z.array(projectSummaryRowSchema),
  totalProjects: z.number(),
});

export const projectDetailResultSchema = z.object({
  project: projectSummaryRowSchema,
  daily: z.array(dailyPointSchema),
  models: z.array(modelBreakdownSchema),
  tools: z.array(toolBreakdownSchema),
  environments: z.array(
    z.object({
      name: z.string(),
      sessions: z.number(),
      tokens: z.number(),
      costMicros: usdMicrosSchema,
    }),
  ),
  topSessions: z.array(sessionRecordSchema),
});

export const sessionsResultSchema = z.object({
  sessions: z.array(sessionRecordSchema),
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
  searchMode: searchModeSchema,
});

const sessionDetailTurnSchema = z.object({
  stepIndex: z.number(),
  eventKind: eventKindSchema,
  createdAt: z.string(),
  model: modelIdSchema,
  tokens: tokenUsageSchema,
  thinkingChars: z.number(),
  mediaCount: z.number(),
  latencyMs: z.number().nullable(),
  costMicros: usdMicrosSchema,
  resolution: priceResolutionSchema,
  toolNames: z.array(z.string()),
  errorCount: z.number(),
  truncatedCount: z.number(),
});

export const sessionDetailResultSchema = z.object({
  session: sessionRecordSchema,
  turns: z.array(sessionDetailTurnSchema),
  subagents: z.array(
    z.object({
      id: conversationIdSchema,
      title: z.string(),
      agentName: z.string().nullable(),
      role: z.string().nullable(),
      nestingDepth: z.number(),
      sessionKind: sessionKindSchema,
      subagentState: subagentStateSchema.nullable(),
      tokens: tokenUsageSchema,
      costMicros: usdMicrosSchema,
    }),
  ),
  sideQuestions: z.array(
    z.object({
      id: conversationIdSchema,
      title: z.string(),
      tokens: tokenUsageSchema,
      costMicros: usdMicrosSchema,
    }),
  ),
});

export const sessionExtrasResultSchema = z.object({
  conversationId: conversationIdSchema,
  artifacts: z.array(
    z.object({
      name: z.string(),
      kind: artifactKindSchema,
      sizeBytes: z.number(),
      summary: z.string().nullable(),
      userFacing: z.boolean(),
    }),
  ),
  taskLogCount: z.number(),
  taskLogs: z.array(z.string()),
  stepOutputCount: z.number(),
  uploadedFileCount: z.number(),
  chapters: z.array(
    z.object({
      title: z.string(),
      startStep: z.number().nullable(),
      endStep: z.number().nullable(),
    }),
  ),
  messageEdges: z.array(
    z.object({
      sender: z.string(),
      recipient: z.string(),
      priority: z.string().nullable(),
      sourceTool: z.string().nullable(),
      count: z.number(),
    }),
  ),
  hasFullTranscript: z.boolean(),
});

export const fullTurnResultSchema = z.discriminatedUnion('found', [
  z.object({
    conversationId: conversationIdSchema,
    stepIndex: z.number(),
    found: z.literal(true),
    source: z.enum(['transcript_full', 'transcript']),
    raw: z.record(z.string(), z.unknown()),
  }),
  z.object({
    conversationId: conversationIdSchema,
    stepIndex: z.number(),
    found: z.literal(false),
    source: z.literal('none'),
    raw: z.null(),
  }),
]);

export const telemetryResultSchema = z.object({
  mcpServers: z.array(
    z.object({
      server: z.string(),
      calls: z.number(),
      sessions: z.number(),
      tools: z.array(z.object({ name: z.string(), calls: z.number() })),
    }),
  ),
  commandExecutables: z.array(
    z.object({ exec: z.string(), calls: z.number(), sessions: z.number() }),
  ),
  bypassSandboxCount: z.number(),
  daemonCommandCount: z.number(),
  fileExtensions: z.array(
    z.object({
      ext: z.string(),
      reads: z.number(),
      edits: z.number(),
      writes: z.number(),
      total: z.number(),
    }),
  ),
  skillsRead: z.array(z.object({ skill: z.string(), reads: z.number(), sessions: z.number() })),
  planningTools: z.array(z.object({ name: z.string(), calls: z.number() })),
  subagentSpawns: z.array(
    z.object({ typeName: z.string(), model: z.string(), count: z.number() }),
  ),
  thinkingByModel: z.array(
    z.object({ model: modelIdSchema, turns: z.number(), thinkingChars: z.number() }),
  ),
  mediaByType: z.array(z.object({ mimeType: z.string(), count: z.number() })),
  avgToolsPerTurn: z.number(),
  parallelTurnCount: z.number(),
  heatmap: z.array(heatmapCellSchema),
});

export const reliabilityResultSchema = z.object({
  totalErrors: z.number(),
  nonZeroExitCount: z.number(),
  errorsByCategory: z.array(z.object({ category: errorCategorySchema, count: z.number() })),
  exitCodes: z.array(
    z.object({
      code: z.number(),
      count: z.number(),
      fieldCount: z.number(),
      regexCount: z.number(),
    }),
  ),
  errorDaily: z.array(
    z.object({ day: z.string(), errors: z.number(), nonZeroExits: z.number() }),
  ),
  latency: z.object({
    userToPlannerP50Ms: z.number().nullable(),
    userToPlannerP95Ms: z.number().nullable(),
    stepP50Ms: z.number().nullable(),
    stepP95Ms: z.number().nullable(),
    medianActiveSessionMs: z.number().nullable(),
    p95ActiveSessionMs: z.number().nullable(),
    idleGapCount: z.number(),
  }),
  truncatedEvents: z.number(),
  daemonVersions: z.array(
    z.object({ version: z.string(), count: z.number(), lastSeenAt: z.string() }),
  ),
  crashCount: z.number(),
  schemaBoundaries: z.array(schemaBoundarySchema),
});

export const exportResultSchema = z.object({
  format: exportFormatSchema,
  scope: exportScopeSchema,
  filename: z.string(),
  mimeType: z.string(),
  content: z.string(),
});

type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export type ContractTypeChecks = [
  AssertEqual<z.output<typeof overviewResultSchema>, OverviewResult>,
  AssertEqual<z.output<typeof projectsResultSchema>, ProjectsResult>,
  AssertEqual<z.output<typeof projectDetailResultSchema>, ProjectDetailResult>,
  AssertEqual<z.output<typeof sessionsResultSchema>, SessionsResult>,
  AssertEqual<z.output<typeof sessionDetailResultSchema>, SessionDetailResult>,
  AssertEqual<z.output<typeof sessionExtrasResultSchema>, SessionExtrasResult>,
  AssertEqual<z.output<typeof fullTurnResultSchema>, FullTurnResult>,
  AssertEqual<z.output<typeof telemetryResultSchema>, TelemetryResult>,
  AssertEqual<z.output<typeof reliabilityResultSchema>, ReliabilityResult>,
  AssertEqual<z.output<typeof exportResultSchema>, ExportResult>,
  AssertEqual<z.output<typeof pricingStatusSchema>, PricingStatus>,
];

export const toolOutputSchemas = {
  [TOOL_NAMES.open_stats]: overviewResultSchema,
  [TOOL_NAMES.app_get_overview]: overviewResultSchema,
  [TOOL_NAMES.app_get_projects]: projectsResultSchema,
  [TOOL_NAMES.app_get_project_detail]: projectDetailResultSchema,
  [TOOL_NAMES.app_list_sessions]: sessionsResultSchema,
  [TOOL_NAMES.app_get_session_detail]: sessionDetailResultSchema,
  [TOOL_NAMES.app_get_session_extras]: sessionExtrasResultSchema,
  [TOOL_NAMES.app_get_turn_full]: fullTurnResultSchema,
  [TOOL_NAMES.app_get_telemetry]: telemetryResultSchema,
  [TOOL_NAMES.app_get_reliability]: reliabilityResultSchema,
  [TOOL_NAMES.app_export_report]: exportResultSchema,
  [TOOL_NAMES.app_get_pricing_status]: pricingStatusSchema,
  [TOOL_NAMES.app_refresh_prices]: pricingStatusSchema,
  [TOOL_NAMES.app_set_price_override]: pricingStatusSchema,
  [TOOL_NAMES.app_reindex]: overviewResultSchema,
} as const;

export type ToolOutputMap = {
  [K in keyof typeof toolOutputSchemas]: z.output<(typeof toolOutputSchemas)[K]>;
};

export function parseToolOutput<K extends keyof ToolOutputMap>(
  toolName: K,
  value: unknown,
): ToolOutputMap[K] {
  const schema = toolOutputSchemas[toolName];
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') || '<root>';
    throw new Error(
      `Invalid payload from ${toolName} (${path}: ${issue?.message ?? 'schema mismatch'}).`,
    );
  }
  return parsed.data as ToolOutputMap[K];
}
