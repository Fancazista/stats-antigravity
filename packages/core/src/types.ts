import {
  CHECKPOINT_MODEL_ID as CHECKPOINT_MODEL_ID_RAW,
  DEFAULT_CLI_PROJECT_ID as DEFAULT_CLI_PROJECT_ID_RAW,
  UNATTRIBUTED_MODEL_ID as UNATTRIBUTED_MODEL_ID_RAW,
  type ErrorCategory,
  type ExitCodeSource,
  type ExportFormat,
  type ExportScope,
  type PriceSource,
  type SessionKind,
  type SessionSortField,
  type SessionSurface,
  type SortDir,
} from './shared.ts';

export {
  ERROR_CATEGORIES,
  EXIT_CODE_SOURCES,
  EXPORT_FORMATS,
  EXPORT_SCOPES,
  PRICE_SOURCES,
  SESSION_KINDS,
  SESSION_SORT_FIELDS,
  SESSION_SURFACES,
  SORT_DIRS,
} from './shared.ts';
export type {
  ErrorCategory,
  ExitCodeSource,
  ExportFormat,
  ExportScope,
  PriceSource,
  SessionKind,
  SessionSortField,
  SessionSurface,
  SortDir,
};

export type ConversationId = string & { readonly __brand: 'ConversationId' };
export type ProjectId = string & { readonly __brand: 'ProjectId' };
export type ModelId = string & { readonly __brand: 'ModelId' };
export type CanonicalModelId = string & { readonly __brand: 'CanonicalModelId' };
/** Integer micro-dollars (1 USD = 1_000_000 UsdMicros) to avoid floating-point drift. */
export type UsdMicros = number & { readonly __brand: 'UsdMicros' };

export const asConversationId = (v: string): ConversationId => v as ConversationId;
export const asProjectId = (v: string): ProjectId => v as ProjectId;
export const asModelId = (v: string): ModelId => v as ModelId;
export const asCanonicalModelId = (v: string): CanonicalModelId => v as CanonicalModelId;
export const asUsdMicros = (v: number): UsdMicros => {
  if (!Number.isFinite(v) || v < 0) {
    throw new RangeError(`Expected non-negative finite UsdMicros, got ${v}`);
  }
  return Math.round(v) as UsdMicros;
};

/** Sentinel model IDs for tokens that carry no real model name and must never be priced. */
export const UNATTRIBUTED_MODEL_ID = asModelId(UNATTRIBUTED_MODEL_ID_RAW);
export const CHECKPOINT_MODEL_ID = asModelId(CHECKPOINT_MODEL_ID_RAW);
export const OUTSIDE_PROJECT_ID = asProjectId('outside-of-project');
export const DEFAULT_CLI_PROJECT_ID = asProjectId(DEFAULT_CLI_PROJECT_ID_RAW);

export type EventKind = 'planner' | 'checkpoint' | 'error' | 'canceled' | 'invalid';

export interface TokenUsage {
  input: number;
  cacheRead: number;
  output: number;
}

export interface ProjectEnvironment {
  name: string;
  folderUri: string;
}

export interface ProjectRecord {
  id: ProjectId;
  name: string;
  source: 'registry' | 'cli_workspace' | 'outside' | 'unknown';
  workspaceUris: string[];
  environments: ProjectEnvironment[];
  isWorkspaceOnly: boolean;
  hasSidecar: boolean;
}

export interface SessionRecord {
  id: ConversationId;
  title: string;
  preview: string;
  surface: SessionSurface;
  projectId: string | null;
  projectName: string;
  normalizedWorkspace: string | null;
  environmentName: string | null;
  sessionKind: SessionKind;
  workspaceUris: string[];
  parentId: ConversationId | null;
  spawnerId: ConversationId | null;
  agentName: string | null;
  role: string | null;
  nestingDepth: number;
  spawnStepIndex: number | null;
  subagentState: 'alive' | 'killed' | null;
  stepCount: number;
  plannerTurns: number;
  errorCount: number;
  nonZeroExitCount: number;
  firstEventAt: string | null;
  lastEventAt: string;
  lastUserInputAt: string | null;
  lastUserViewAt: string | null;
  activeMs: number;
  wallMs: number;
  idleGapCount: number;
  tokens: TokenUsage;
  unattributedTokens: number;
  checkpointTokens: number;
  thinkingChars: number;
  mediaCount: number;
  truncatedCount: number;
  status: string | null;
  notFullyIdle: boolean;
  killed: boolean;
  pinned: boolean;
  archived: boolean;
  hasWaitingSteps: boolean;
  models: ModelId[];
  costMicros: UsdMicros;
  unpricedTokens: TokenUsage;
}

export interface TurnEvent {
  conversationId: ConversationId;
  stepIndex: number;
  eventKind: EventKind;
  createdAt: string;
  day: string; // YYYY-MM-DD (UTC)
  model: ModelId;
  tokens: TokenUsage;
  thinkingChars: number;
  mediaCount: number;
  mediaTypes: string[];
  latencyMs: number | null;
  toolNames: string[];
  errorCount: number;
  truncatedCount: number;
}

export interface ExtractedToolCall {
  conversationId: ConversationId;
  stepIndex: number;
  toolName: string;
  mcpServer: string | null;
  mcpTool: string | null;
  commandExec: string | null;
  bypassSandbox: boolean;
  isDaemon: boolean;
  fileExt: string | null;
  skillName: string | null;
  subagentType: string | null;
  subagentModel: string | null;
  createdAt: string;
}

export interface ExtractedErrorEvent {
  conversationId: ConversationId;
  stepIndex: number;
  eventType: string;
  category: ErrorCategory;
  exitCode: number | null;
  exitCodeSource: ExitCodeSource | null;
  createdAt: string;
}

export interface ModelPrice {
  canonicalId: CanonicalModelId;
  inputPer1M: UsdMicros;
  cacheReadPer1M: UsdMicros;
  outputPer1M: UsdMicros;
  source: PriceSource;
  updatedAt: string;
}

export type PriceResolution =
  | { status: 'exact'; price: ModelPrice; matchedVia: 'direct' | 'alias' }
  | { status: 'fallback'; price: ModelPrice; reason: 'tier-stripped' | 'seed' }
  | { status: 'unpriced'; model: ModelId };

export interface StatsFilter {
  from?: string;
  to?: string;
  tzOffsetMinutes?: number;
  surface?: SessionSurface[];
  projectId?: string[];
  model?: ModelId[];
  sessionKind?: SessionKind[];
  includeSubagents?: boolean;
  includeSideQuestions?: boolean;
  hasErrors?: boolean;
  onlyUnread?: boolean;
  onlyActive?: boolean;
  search?: string;
}

export interface CostSummary {
  pricedUsdMicros: UsdMicros;
  cacheUsdSavedMicros: UsdMicros;
  unpricedTokens: TokenUsage;
  unpricedModels: ModelId[];
  unattributedTokens: number;
  checkpointTokens: number;
}

export interface DailyPoint {
  day: string;
  sessions: number;
  turns: number;
  tokens: TokenUsage;
  costMicros: UsdMicros;
  errors: number;
  nonZeroExits: number;
}

export interface DailyModelPoint {
  day: string;
  model: ModelId;
  tokens: number;
  costMicros: UsdMicros;
}

export interface ModelBreakdown {
  model: ModelId;
  turns: number;
  sessions: number;
  tokens: TokenUsage;
  costMicros: UsdMicros;
  resolution: PriceResolution;
}

export interface ToolBreakdown {
  name: string;
  calls: number;
  sessions: number;
}

export interface SurfaceBreakdown {
  surface: SessionSurface;
  sessions: number;
  turns: number;
  tokens: TokenUsage;
  costMicros: UsdMicros;
}

export interface HeatmapCell {
  weekday: number; // 0 (Sun) .. 6 (Sat)
  hour: number; // 0 .. 23
  turns: number;
  tokens: number;
}

export interface SchemaBoundary {
  date: string;
  label: string;
}

export interface PricingStatus {
  models: Array<{
    model: ModelId;
    turns: number;
    resolution: PriceResolution;
  }>;
  catalogSize: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastSource: PriceSource | null;
  lastError: string | null;
  ttlHours: number;
  isStale: boolean;
}

export interface OverviewResult {
  totalSessions: number;
  subagentSessions: number;
  totalTurns: number;
  totalErrors: number;
  nonZeroExitCount: number;
  activeMs: number;
  unattributedTokens: number;
  checkpointTokens: number;
  thinkingChars: number;
  mediaCount: number;
  tokens: TokenUsage;
  cacheHitRate: number; // 0..1
  cost: CostSummary;
  dateRange: { from: string | null; to: string | null };
  daily: DailyPoint[];
  dailyByModel: DailyModelPoint[];
  models: ModelBreakdown[];
  tools: ToolBreakdown[];
  surfaces: SurfaceBreakdown[];
  heatmap: HeatmapCell[];
  activeDayStreak: number;
  schemaBoundaries: SchemaBoundary[];
  availableModels: ModelId[];
  availableProjects: Array<{ id: string; name: string }>;
  availableSurfaces: SessionSurface[];
  pricingStatus: PricingStatus;
  indexedAt: string;
  indexDurationMs: number;
}

export interface ProjectSummaryRow {
  id: string;
  name: string;
  source: ProjectRecord['source'];
  sessions: number;
  rootSessions: number;
  subagentSessions: number;
  turns: number;
  errorCount: number;
  nonZeroExitCount: number;
  tokens: TokenUsage;
  unattributedTokens: number;
  checkpointTokens: number;
  cacheHitRate: number;
  costMicros: UsdMicros;
  unpricedTokens: TokenUsage;
  environments: string[];
  lastEventAt: string | null;
}

export interface ProjectsResult {
  projects: ProjectSummaryRow[];
  totalProjects: number;
}

export interface ProjectDetailResult {
  project: ProjectSummaryRow;
  daily: DailyPoint[];
  models: ModelBreakdown[];
  tools: ToolBreakdown[];
  environments: Array<{ name: string; sessions: number; tokens: number; costMicros: UsdMicros }>;
  topSessions: SessionRecord[];
}

export interface SessionsQuery {
  filter?: StatsFilter;
  sort?: SessionSortField;
  sortDir?: SortDir;
  offset?: number;
  limit?: number;
}

export interface SessionsResult {
  sessions: SessionRecord[];
  total: number;
  offset: number;
  limit: number;
  searchMode: 'none' | 'fts' | 'like';
}

export interface SessionDetailTurn {
  stepIndex: number;
  eventKind: EventKind;
  createdAt: string;
  model: ModelId;
  tokens: TokenUsage;
  thinkingChars: number;
  mediaCount: number;
  latencyMs: number | null;
  costMicros: UsdMicros;
  resolution: PriceResolution;
  toolNames: string[];
  errorCount: number;
  truncatedCount: number;
}

export interface SessionDetailResult {
  session: SessionRecord;
  turns: SessionDetailTurn[];
  subagents: Array<{
    id: ConversationId;
    title: string;
    agentName: string | null;
    role: string | null;
    nestingDepth: number;
    sessionKind: SessionKind;
    subagentState: 'alive' | 'killed' | null;
    tokens: TokenUsage;
    costMicros: UsdMicros;
  }>;
  sideQuestions: Array<{
    id: ConversationId;
    title: string;
    tokens: TokenUsage;
    costMicros: UsdMicros;
  }>;
}

export interface SessionChapter {
  title: string;
  startStep: number | null;
  endStep: number | null;
}

export interface SessionMessageEdge {
  sender: string;
  recipient: string;
  priority: string | null;
  sourceTool: string | null;
  count: number;
}

export interface SessionArtifactInfo {
  name: string;
  kind: 'md' | 'mp4' | 'image' | 'json' | 'other';
  sizeBytes: number;
  summary: string | null;
  userFacing: boolean;
}

export interface SessionExtrasResult {
  conversationId: ConversationId;
  artifacts: SessionArtifactInfo[];
  taskLogCount: number;
  taskLogs: string[];
  stepOutputCount: number;
  uploadedFileCount: number;
  chapters: SessionChapter[];
  messageEdges: SessionMessageEdge[];
  hasFullTranscript: boolean;
}

export type FullTurnResult =
  | {
      conversationId: ConversationId;
      stepIndex: number;
      found: true;
      source: 'transcript_full' | 'transcript';
      raw: Record<string, unknown>;
    }
  | {
      conversationId: ConversationId;
      stepIndex: number;
      found: false;
      source: 'none';
      raw: null;
    };

export interface TelemetryResult {
  mcpServers: Array<{ server: string; calls: number; sessions: number; tools: Array<{ name: string; calls: number }> }>;
  commandExecutables: Array<{ exec: string; calls: number; sessions: number }>;
  bypassSandboxCount: number;
  daemonCommandCount: number;
  fileExtensions: Array<{ ext: string; reads: number; edits: number; writes: number; total: number }>;
  skillsRead: Array<{ skill: string; reads: number; sessions: number }>;
  planningTools: Array<{ name: string; calls: number }>;
  subagentSpawns: Array<{ typeName: string; model: string; count: number }>;
  thinkingByModel: Array<{ model: ModelId; turns: number; thinkingChars: number }>;
  mediaByType: Array<{ mimeType: string; count: number }>;
  avgToolsPerTurn: number;
  parallelTurnCount: number;
  heatmap: HeatmapCell[];
}

export interface ReliabilityResult {
  totalErrors: number;
  nonZeroExitCount: number;
  errorsByCategory: Array<{ category: ErrorCategory; count: number }>;
  exitCodes: Array<{ code: number; count: number; fieldCount: number; regexCount: number }>;
  errorDaily: Array<{ day: string; errors: number; nonZeroExits: number }>;
  latency: {
    userToPlannerP50Ms: number | null;
    userToPlannerP95Ms: number | null;
    stepP50Ms: number | null;
    stepP95Ms: number | null;
    medianActiveSessionMs: number | null;
    p95ActiveSessionMs: number | null;
    idleGapCount: number;
  };
  truncatedEvents: number;
  daemonVersions: Array<{ version: string; count: number; lastSeenAt: string }>;
  crashCount: number;
  schemaBoundaries: SchemaBoundary[];
}

export interface PriceOverrideInput {
  canonicalId: string;
  inputPer1MUsd: number;
  cacheReadPer1MUsd: number;
  outputPer1MUsd: number;
}

export interface ExportResult {
  format: ExportFormat;
  scope: ExportScope;
  filename: string;
  mimeType: string;
  content: string;
}
