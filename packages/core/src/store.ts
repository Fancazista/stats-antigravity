import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { initSchema } from './indexer/schema.ts';
import { syncIndex } from './indexer/sync.ts';
import {
  indexDbPath,
  overridesPath,
  resolveAntigravityCliDir,
  resolveAntigravityDir,
  resolveConfigDir,
  resolveDataDir,
  summariesDbPath,
} from './paths.ts';
import { PricingService } from './pricing/service.ts';
import { buildExportReport } from './query/export.ts';
import { buildPricingStatus, queryOverview } from './query/overview.ts';
import { queryProjectDetail, queryProjects } from './query/projects.ts';
import { queryReliability } from './query/reliability.ts';
import {
  querySessionDetail,
  querySessionExtras,
  querySessions,
  queryTurnFull,
} from './query/sessions.ts';
import { queryTelemetry } from './query/telemetry.ts';
import type {
  ExportFormat,
  ExportResult,
  ExportScope,
  FullTurnResult,
  OverviewResult,
  PriceOverrideInput,
  PricingStatus,
  ProjectDetailResult,
  ProjectsResult,
  ReliabilityResult,
  SessionDetailResult,
  SessionExtrasResult,
  SessionsQuery,
  SessionsResult,
  StatsFilter,
  TelemetryResult,
} from './types.ts';

export interface StatsStoreOptions {
  antigravityDir?: string;
  antigravityCliDir?: string;
  configDir?: string;
  dataDir?: string;
  ttlHours?: number;
}

export class StatsStore {
  readonly antigravityDir: string;
  readonly antigravityCliDir: string;
  readonly configDir: string;
  readonly dataDir: string;
  private readonly db: Database;
  private readonly pricing: PricingService;
  private readonly summariesFiles: string[];
  private lastIndexedAt: string;
  private lastIndexDurationMs = 0;

  constructor(opts?: StatsStoreOptions) {
    this.antigravityDir = resolveAntigravityDir(opts?.antigravityDir);
    this.antigravityCliDir = resolveAntigravityCliDir(
      opts?.antigravityCliDir,
      this.antigravityDir,
    );
    this.configDir = resolveConfigDir(opts?.configDir, this.antigravityDir);
    this.dataDir = resolveDataDir(opts?.dataDir);
    mkdirSync(this.dataDir, { recursive: true });

    this.summariesFiles = [
      summariesDbPath(this.antigravityDir),
      summariesDbPath(this.antigravityCliDir),
    ];

    this.db = new Database(indexDbPath(this.dataDir));
    initSchema(this.db);
    this.pricing = new PricingService(
      this.db,
      overridesPath(this.dataDir),
      opts?.ttlHours !== undefined ? { ttlHours: opts.ttlHours } : undefined,
    );

    const metaStmt = this.db.prepare(
      "SELECT value FROM schema_meta WHERE key = 'last_indexed_at'",
    );
    try {
      const row = metaStmt.get() as { value: string } | null;
      this.lastIndexedAt = row?.value ?? new Date(0).toISOString();
    } finally {
      metaStmt.finalize();
    }
  }

  sync(opts?: { full?: boolean }): {
    scanned: number;
    updated: number;
    removed: number;
    durationMs: number;
  } {
    const result = syncIndex({
      db: this.db,
      antigravityDir: this.antigravityDir,
      antigravityCliDir: this.antigravityCliDir,
      configDir: this.configDir,
      summariesFiles: this.summariesFiles,
      ...(opts?.full !== undefined ? { full: opts.full } : {}),
    });
    this.lastIndexedAt = result.indexedAt;
    this.lastIndexDurationMs = result.durationMs;

    return {
      scanned: result.scanned,
      updated: result.updated,
      removed: result.removed,
      durationMs: result.durationMs,
    };
  }

  getOverview(filter?: StatsFilter): OverviewResult {
    return queryOverview(
      this.db,
      this.pricing,
      this.summariesFiles,
      filter,
      this.lastIndexedAt,
      this.lastIndexDurationMs,
    );
  }

  getProjects(filter?: StatsFilter): ProjectsResult {
    return queryProjects(this.db, this.pricing, this.summariesFiles, filter);
  }

  getProjectDetail(projectId: string, filter?: StatsFilter): ProjectDetailResult | null {
    return queryProjectDetail(this.db, this.pricing, this.summariesFiles, projectId, filter);
  }

  listSessions(query?: SessionsQuery): SessionsResult {
    return querySessions(this.db, this.pricing, this.summariesFiles, query);
  }

  getSessionDetail(conversationId: string): SessionDetailResult | null {
    return querySessionDetail(this.db, this.pricing, conversationId);
  }

  getSessionExtras(conversationId: string): SessionExtrasResult | null {
    return querySessionExtras(this.db, conversationId);
  }

  getTurnFull(conversationId: string, stepIndex: number): FullTurnResult {
    return queryTurnFull(this.db, conversationId, stepIndex);
  }

  getTelemetry(filter?: StatsFilter): TelemetryResult {
    return queryTelemetry(this.db, this.summariesFiles, filter);
  }

  getReliability(filter?: StatsFilter): ReliabilityResult {
    return queryReliability(this.db, this.summariesFiles, filter);
  }

  exportReport(opts: {
    format: ExportFormat;
    scope: ExportScope;
    filter?: StatsFilter;
  }): ExportResult {
    return buildExportReport(
      this.db,
      this.pricing,
      this.summariesFiles,
      opts,
      this.lastIndexedAt,
      this.lastIndexDurationMs,
    );
  }

  getPricingStatus(): PricingStatus {
    return buildPricingStatus(this.db, this.pricing);
  }

  async refreshPrices(opts?: { force?: boolean }): Promise<PricingStatus> {
    await this.pricing.refreshIfStale(opts);
    return this.getPricingStatus();
  }

  setPriceOverride(input: PriceOverrideInput): PricingStatus {
    this.pricing.setOverride(input);
    return this.getPricingStatus();
  }

  close(): void {
    this.db.close();
  }
}
