import type { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isRecord, parseNonNegativeNumber } from '../internal/parse.ts';
import {
  asCanonicalModelId,
  asUsdMicros,
  type ModelId,
  type ModelPrice,
  type PriceOverrideInput,
  type PriceResolution,
  type PriceSource,
} from '../types.ts';
import {
  MICROS_PER_USD,
  SEED_UPDATED_AT,
  normalizeModelId,
  parseLiteLLMCatalog,
  parseOpenRouterCatalog,
  resolvePrice,
} from './resolve.ts';

export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
export const LITELLM_PRICES_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const FETCH_TIMEOUT_MS = 10_000;

export async function fetchOpenRouterPrices(
  fetchImpl: typeof fetch = fetch,
): Promise<ModelPrice[]> {
  const response = await fetchImpl(OPENROUTER_MODELS_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`OpenRouter fetch failed: HTTP ${response.status}`);
  }
  const payload = await response.json();
  const entries = parseOpenRouterCatalog(payload, new Date().toISOString());
  if (entries.length === 0) {
    throw new Error('OpenRouter payload returned no usable model prices');
  }
  return entries;
}

export async function fetchLiteLLMPrices(
  fetchImpl: typeof fetch = fetch,
): Promise<ModelPrice[]> {
  const response = await fetchImpl(LITELLM_PRICES_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`LiteLLM fetch failed: HTTP ${response.status}`);
  }
  const payload = await response.json();
  const entries = parseLiteLLMCatalog(payload, new Date().toISOString());
  if (entries.length === 0) {
    throw new Error('LiteLLM payload returned no usable model prices');
  }
  return entries;
}

interface StoredOverrideEntry {
  inputPer1MUsd: number;
  cacheReadPer1MUsd: number;
  outputPer1MUsd: number;
  updatedAt: string;
}

function validateUsdRate(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid override rate for ${field}: must be a non-negative finite number`);
  }
  return value;
}

function readRawOverrides(filePath: string): Record<string, StoredOverrideEntry> {
  if (!existsSync(filePath)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
  if (!isRecord(parsed)) {
    return {};
  }

  const clean: Record<string, StoredOverrideEntry> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!isRecord(value)) continue;
    const row = value;
    const input = parseNonNegativeNumber(row.inputPer1MUsd);
    const cacheRead = parseNonNegativeNumber(row.cacheReadPer1MUsd);
    const output = parseNonNegativeNumber(row.outputPer1MUsd);
    if (input === null || cacheRead === null || output === null) continue;
    const updatedAt =
      typeof row.updatedAt === 'string' && row.updatedAt ? row.updatedAt : SEED_UPDATED_AT;
    clean[normalizeModelId(key)] = {
      inputPer1MUsd: input,
      cacheReadPer1MUsd: cacheRead,
      outputPer1MUsd: output,
      updatedAt,
    };
  }
  return clean;
}

function rawOverridesToMap(
  raw: Record<string, StoredOverrideEntry>,
): Map<string, ModelPrice> {
  const map = new Map<string, ModelPrice>();
  for (const [id, entry] of Object.entries(raw)) {
    map.set(id, {
      canonicalId: asCanonicalModelId(id),
      inputPer1M: asUsdMicros(entry.inputPer1MUsd * MICROS_PER_USD),
      cacheReadPer1M: asUsdMicros(entry.cacheReadPer1MUsd * MICROS_PER_USD),
      outputPer1M: asUsdMicros(entry.outputPer1MUsd * MICROS_PER_USD),
      source: 'override',
      updatedAt: entry.updatedAt,
    });
  }
  return map;
}

export function loadOverrides(filePath: string): Map<string, ModelPrice> {
  return rawOverridesToMap(readRawOverrides(filePath));
}

export function saveOverride(
  filePath: string,
  input: PriceOverrideInput,
): Map<string, ModelPrice> {
  const canonicalId = normalizeModelId(input.canonicalId);
  if (!canonicalId) {
    throw new Error('canonicalId is required');
  }
  const inputPer1MUsd = validateUsdRate(input.inputPer1MUsd, 'inputPer1MUsd');
  const cacheReadPer1MUsd = validateUsdRate(input.cacheReadPer1MUsd, 'cacheReadPer1MUsd');
  const outputPer1MUsd = validateUsdRate(input.outputPer1MUsd, 'outputPer1MUsd');

  const existing = readRawOverrides(filePath);
  existing[canonicalId] = {
    inputPer1MUsd,
    cacheReadPer1MUsd,
    outputPer1MUsd,
    updatedAt: new Date().toISOString(),
  };

  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(tmpPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    renameSync(tmpPath, filePath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }

  return rawOverridesToMap(existing);
}

interface PricingCacheRow {
  canonical_id: string;
  input_per_1m: number;
  cache_read_per_1m: number;
  output_per_1m: number;
  source: PriceSource;
  updated_at: string;
}

interface PricingMetaState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastSource: PriceSource | null;
  lastError: string | null;
}

export class PricingService {
  readonly ttlHours: number;
  private readonly fetchImpl: typeof fetch;
  private catalog: Map<string, ModelPrice>;
  private overrides: Map<string, ModelPrice>;
  private inFlight: Promise<boolean> | null = null;

  constructor(
    private readonly db: Database,
    private readonly overridesFilePath: string,
    opts?: { ttlHours?: number; fetchImpl?: typeof fetch },
  ) {
    this.ttlHours = opts?.ttlHours ?? 24;
    this.fetchImpl = opts?.fetchImpl ?? fetch;
    this.catalog = this.loadCatalogFromDb();
    this.overrides = loadOverrides(this.overridesFilePath);
  }

  private loadCatalogFromDb(): Map<string, ModelPrice> {
    const rows = this.db
      .query(
        'SELECT canonical_id, input_per_1m, cache_read_per_1m, output_per_1m, source, updated_at FROM pricing_cache',
      )
      .all() as PricingCacheRow[];
    const map = new Map<string, ModelPrice>();
    for (const row of rows) {
      map.set(row.canonical_id, {
        canonicalId: asCanonicalModelId(row.canonical_id),
        inputPer1M: asUsdMicros(row.input_per_1m),
        cacheReadPer1M: asUsdMicros(row.cache_read_per_1m),
        outputPer1M: asUsdMicros(row.output_per_1m),
        source: row.source,
        updatedAt: row.updated_at,
      });
    }
    return map;
  }

  private readMeta(): PricingMetaState {
    const rows = this.db
      .query('SELECT key, value FROM pricing_meta')
      .all() as Array<{ key: string; value: string }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const rawSource = map.get('last_source') ?? null;
    const lastSource: PriceSource | null =
      rawSource === 'override' ||
      rawSource === 'openrouter' ||
      rawSource === 'litellm' ||
      rawSource === 'seed'
        ? rawSource
        : null;
    return {
      lastAttemptAt: map.get('last_attempt_at') ?? null,
      lastSuccessAt: map.get('last_success_at') ?? null,
      lastSource,
      lastError: map.get('last_error') ?? null,
    };
  }

  private writeMeta(key: string, value: string | null): void {
    if (value === null) {
      this.db.query('DELETE FROM pricing_meta WHERE key = ?').run(key);
      return;
    }
    this.db
      .query('INSERT OR REPLACE INTO pricing_meta (key, value) VALUES (?, ?)')
      .run(key, value);
  }

  getCatalog(): ReadonlyMap<string, ModelPrice> {
    return this.catalog;
  }

  getOverrides(): ReadonlyMap<string, ModelPrice> {
    return this.overrides;
  }

  resolve(model: ModelId): PriceResolution {
    return resolvePrice(model, this.catalog, this.overrides);
  }

  setOverride(input: PriceOverrideInput): void {
    this.overrides = saveOverride(this.overridesFilePath, input);
  }

  getMeta(): PricingMetaState & { ttlHours: number; isStale: boolean; catalogSize: number } {
    const meta = this.readMeta();
    const ttlMs = this.ttlHours * 3_600_000;
    const successMs = meta.lastSuccessAt ? Date.parse(meta.lastSuccessAt) : NaN;
    const isStale = !Number.isFinite(successMs) || Date.now() - successMs >= ttlMs;
    return {
      ...meta,
      ttlHours: this.ttlHours,
      isStale,
      catalogSize: this.catalog.size,
    };
  }

  async refreshIfStale(opts?: { force?: boolean }): Promise<boolean> {
    if (!opts?.force && !this.getMeta().isStale) {
      return false;
    }
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = this.doRefresh().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async doRefresh(): Promise<boolean> {
    const attemptAt = new Date().toISOString();
    this.writeMeta('last_attempt_at', attemptAt);

    const errors: string[] = [];
    const merged = new Map<string, ModelPrice>();
    let lastSource: PriceSource | null = null;

    try {
      const litellmEntries = await fetchLiteLLMPrices(this.fetchImpl);
      for (const entry of litellmEntries) {
        merged.set(entry.canonicalId, entry);
      }
      if (litellmEntries.length > 0) {
        lastSource = 'litellm';
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }

    try {
      const openRouterEntries = await fetchOpenRouterPrices(this.fetchImpl);
      for (const entry of openRouterEntries) {
        merged.set(entry.canonicalId, entry);
      }
      if (openRouterEntries.length > 0) {
        lastSource = 'openrouter';
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }

    if (merged.size === 0 || lastSource === null) {
      this.writeMeta('last_error', errors.join('; ') || 'All pricing sources failed');
      return false;
    }

    const upsert = this.db.prepare(`
      INSERT OR REPLACE INTO pricing_cache (
        canonical_id, input_per_1m, cache_read_per_1m, output_per_1m, source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    try {
      const commit = this.db.transaction(() => {
        this.db.run('DELETE FROM pricing_cache');
        for (const entry of merged.values()) {
          upsert.run(
            entry.canonicalId,
            entry.inputPer1M,
            entry.cacheReadPer1M,
            entry.outputPer1M,
            entry.source,
            entry.updatedAt,
          );
        }
        this.writeMeta('last_success_at', new Date().toISOString());
        this.writeMeta('last_source', lastSource);
        this.writeMeta('last_error', errors.length > 0 ? errors.join('; ') : null);
      });
      commit();
    } finally {
      upsert.finalize();
    }

    this.catalog = merged;
    return true;
  }
}
