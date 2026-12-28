import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CHECKPOINT_MODEL_ID,
  PricingService,
  UNATTRIBUTED_MODEL_ID,
  asCanonicalModelId,
  asModelId,
  asUsdMicros,
  calculateCacheSavedMicros,
  calculateCostMicros,
  isSentinelModel,
  loadOverrides,
  parseLiteLLMCatalog,
  parseOpenRouterCatalog,
  resolvePrice,
  saveOverride,
  type ModelPrice,
} from '../index.ts';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'stats-ag-pricing-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const makeCatalogEntry = (
  id: string,
  inputUsd: number,
  cacheReadUsd: number,
  outputUsd: number,
  source: ModelPrice['source'] = 'openrouter',
): ModelPrice => ({
  canonicalId: asCanonicalModelId(id),
  inputPer1M: asUsdMicros(inputUsd * 1_000_000),
  cacheReadPer1M: asUsdMicros(cacheReadUsd * 1_000_000),
  outputPer1M: asUsdMicros(outputUsd * 1_000_000),
  source,
  updatedAt: '2026-12-01T00:00:00Z',
});

describe('resolvePrice', () => {
  test('matches exact catalog entry directly', () => {
    const catalog = new Map<string, ModelPrice>([
      ['gpt-4o', makeCatalogEntry('gpt-4o', 2.5, 1.25, 10.0)],
    ]);
    const res = resolvePrice(asModelId('gpt-4o'), catalog, new Map());
    expect(res.status).toBe('exact');
    if (res.status === 'exact') {
      expect(res.matchedVia).toBe('direct');
      expect(res.price.inputPer1M).toBe(asUsdMicros(2_500_000));
      expect(res.price.source).toBe('openrouter');
    }
  });

  test('strips tier suffixes to match seed catalog', () => {
    const helium = resolvePrice(
      asModelId('gemini-helium-tiered-xhigh'),
      new Map(),
      new Map(),
    );
    expect(helium.status).toBe('fallback');
    if (helium.status === 'fallback') {
      expect(helium.reason).toBe('tier-stripped');
      expect(helium.price.canonicalId).toBe(asCanonicalModelId('gemini-helium'));
      expect(helium.price.source).toBe('seed');
      expect(helium.price.inputPer1M).toBe(asUsdMicros(1_500_000));
      expect(helium.price.cacheReadPer1M).toBe(asUsdMicros(75_000));
      expect(helium.price.outputPer1M).toBe(asUsdMicros(7_500_000));
    }

    const hydrogen = resolvePrice(
      asModelId('gemini-4-hydrogen-tiered-high'),
      new Map(),
      new Map(),
    );
    expect(hydrogen.status).toBe('fallback');
    if (hydrogen.status === 'fallback') {
      expect(hydrogen.reason).toBe('tier-stripped');
      expect(hydrogen.price.canonicalId).toBe(asCanonicalModelId('gemini-4-hydrogen'));
      expect(hydrogen.price.source).toBe('seed');
      expect(hydrogen.price.inputPer1M).toBe(asUsdMicros(1_500_000));
    }
  });

  test('returns fallback reason seed when matching base seed model directly', () => {
    const neon = resolvePrice(asModelId('gemini-4-neon'), new Map(), new Map());
    expect(neon.status).toBe('fallback');
    if (neon.status === 'fallback') {
      expect(neon.reason).toBe('seed');
      expect(neon.price.source).toBe('seed');
      expect(neon.price.outputPer1M).toBe(asUsdMicros(15_000_000));
    }
  });

  test('gives overrides precedence over catalog and seed', () => {
    const catalog = new Map<string, ModelPrice>([
      ['gemini-helium', makeCatalogEntry('gemini-helium', 9, 9, 9)],
    ]);
    const overrides = new Map<string, ModelPrice>([
      ['gemini-helium', makeCatalogEntry('gemini-helium', 2, 0.1, 8, 'override')],
    ]);

    const exact = resolvePrice(asModelId('gemini-helium'), catalog, overrides);
    expect(exact.status).toBe('exact');
    if (exact.status === 'exact') {
      expect(exact.price.source).toBe('override');
      expect(exact.price.inputPer1M).toBe(asUsdMicros(2_000_000));
    }

    const stripped = resolvePrice(
      asModelId('gemini-helium-tiered-xhigh'),
      catalog,
      overrides,
    );
    expect(stripped.status).toBe('fallback');
    if (stripped.status === 'fallback') {
      expect(stripped.reason).toBe('tier-stripped');
      expect(stripped.price.source).toBe('override');
      expect(stripped.price.outputPer1M).toBe(asUsdMicros(8_000_000));
    }
  });

  test('returns unpriced for unknown models', () => {
    const res = resolvePrice(asModelId('mystery-model-99'), new Map(), new Map());
    expect(res).toEqual({ status: 'unpriced', model: asModelId('mystery-model-99') });
  });

  test('returns unpriced for sentinel models even when present in overrides or catalog', () => {
    const catalog = new Map<string, ModelPrice>([
      [UNATTRIBUTED_MODEL_ID, makeCatalogEntry(UNATTRIBUTED_MODEL_ID, 5, 1, 10)],
      [CHECKPOINT_MODEL_ID, makeCatalogEntry(CHECKPOINT_MODEL_ID, 5, 1, 10)],
    ]);
    const overrides = new Map<string, ModelPrice>([
      [UNATTRIBUTED_MODEL_ID, makeCatalogEntry(UNATTRIBUTED_MODEL_ID, 2, 0.5, 4, 'override')],
      [CHECKPOINT_MODEL_ID, makeCatalogEntry(CHECKPOINT_MODEL_ID, 2, 0.5, 4, 'override')],
    ]);

    expect(resolvePrice(UNATTRIBUTED_MODEL_ID, catalog, overrides)).toEqual({
      status: 'unpriced',
      model: UNATTRIBUTED_MODEL_ID,
    });
    expect(resolvePrice(CHECKPOINT_MODEL_ID, catalog, overrides)).toEqual({
      status: 'unpriced',
      model: CHECKPOINT_MODEL_ID,
    });
    expect(resolvePrice(asModelId(' __UNATTRIBUTED__ '), catalog, overrides)).toEqual({
      status: 'unpriced',
      model: asModelId(' __UNATTRIBUTED__ '),
    });
  });
});

describe('isSentinelModel', () => {
  test('identifies unattributed and checkpoint sentinel ids only', () => {
    expect(isSentinelModel(UNATTRIBUTED_MODEL_ID)).toBe(true);
    expect(isSentinelModel(CHECKPOINT_MODEL_ID)).toBe(true);
    expect(isSentinelModel(asModelId(' __CHECKPOINT__ '))).toBe(true);
    expect(isSentinelModel(asModelId('gemini-2.5-pro'))).toBe(false);
    expect(isSentinelModel(asModelId(''))).toBe(false);
  });
});

describe('calculateCostMicros', () => {
  test('computes rounded integer micro-dollars', () => {
    const price = makeCatalogEntry('gemini-helium', 1.5, 0.075, 7.5, 'seed');
    const cost = calculateCostMicros(
      { input: 100_000, cacheRead: 200_000, output: 10_000 },
      price,
    );
    expect(cost).toBe(asUsdMicros(240_000));

    const fractional = calculateCostMicros({ input: 1, cacheRead: 0, output: 0 }, price);
    expect(fractional).toBe(asUsdMicros(2));
  });
});

describe('calculateCacheSavedMicros', () => {
  test('computes integer micro-dollars saved vs full input rate and clamps at zero', () => {
    const price = makeCatalogEntry('gemini-helium', 1.5, 0.075, 7.5, 'seed');
    const saved = calculateCacheSavedMicros(
      { input: 50_000, cacheRead: 200_000, output: 10_000 },
      price,
    );
    expect(saved).toBe(asUsdMicros(285_000));

    const rounding = calculateCacheSavedMicros(
      { input: 0, cacheRead: 1, output: 0 },
      makeCatalogEntry('round-test', 2.0, 0.5, 4.0),
    );
    expect(rounding).toBe(asUsdMicros(2));

    const noSavings = calculateCacheSavedMicros(
      { input: 0, cacheRead: 500_000, output: 0 },
      makeCatalogEntry('no-discount', 1.0, 1.5, 4.0),
    );
    expect(noSavings).toBe(asUsdMicros(0));
  });
});

describe('remote catalog boundary parsers', () => {
  test('parses OpenRouter pricing payload safely', () => {
    const entries = parseOpenRouterCatalog(
      {
        data: [
          {
            id: 'google/gemini-2.5-pro',
            pricing: {
              prompt: '0.00000125',
              input_cache_read: '0.000000125',
              completion: '0.00001',
            },
          },
          {
            id: 'anthropic/claude-sonnet-4:free',
            pricing: { prompt: '0', completion: '0' },
          },
          {
            id: 'broken/no-pricing',
          },
          null,
        ],
      },
      '2026-12-01T00:00:00Z',
    );

    const byId = new Map(entries.map((e) => [e.canonicalId, e]));
    expect(byId.get(asCanonicalModelId('gemini-2.5-pro'))).toEqual({
      canonicalId: asCanonicalModelId('gemini-2.5-pro'),
      inputPer1M: asUsdMicros(1_250_000),
      cacheReadPer1M: asUsdMicros(125_000),
      outputPer1M: asUsdMicros(10_000_000),
      source: 'openrouter',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    expect(byId.has(asCanonicalModelId('google/gemini-2.5-pro'))).toBe(true);
    expect(byId.has(asCanonicalModelId('claude-sonnet-4'))).toBe(false);
    expect(parseOpenRouterCatalog({}, '2026-12-01T00:00:00Z')).toEqual([]);
  });

  test('parses LiteLLM pricing payload safely', () => {
    const entries = parseLiteLLMCatalog(
      {
        sample_spec: { input_cost_per_token: 0.1, output_cost_per_token: 0.2 },
        'gemini/gemini-2.5-flash': {
          input_cost_per_token: 0.0000003,
          cache_read_input_token_cost: 0.00000003,
          output_cost_per_token: 0.0000025,
          mode: 'chat',
        },
        'text-embedding-3-small': {
          input_cost_per_token: 0.00000002,
          output_cost_per_token: 0,
          mode: 'embedding',
        },
        'gpt-4o': {
          input_cost_per_token: 0.0000025,
          output_cost_per_token: 0.00001,
        },
      },
      '2026-12-01T00:00:00Z',
    );

    const byId = new Map(entries.map((e) => [e.canonicalId, e]));
    expect(byId.get(asCanonicalModelId('gemini-2.5-flash'))).toEqual({
      canonicalId: asCanonicalModelId('gemini-2.5-flash'),
      inputPer1M: asUsdMicros(300_000),
      cacheReadPer1M: asUsdMicros(30_000),
      outputPer1M: asUsdMicros(2_500_000),
      source: 'litellm',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    expect(byId.get(asCanonicalModelId('gpt-4o'))?.cacheReadPer1M).toBe(
      asUsdMicros(2_500_000),
    );
    expect(byId.has(asCanonicalModelId('sample_spec'))).toBe(false);
    expect(byId.has(asCanonicalModelId('text-embedding-3-small'))).toBe(false);
    expect(parseLiteLLMCatalog(null, '2026-12-01T00:00:00Z')).toEqual([]);
  });
});

describe('overrides persistence', () => {
  test('saves and reloads overrides from JSON file', () => {
    const file = join(makeTempDir(), 'nested', 'pricing-overrides.json');
    expect(loadOverrides(file).size).toBe(0);

    saveOverride(file, {
      canonicalId: 'Custom-Model',
      inputPer1MUsd: 2.5,
      cacheReadPer1MUsd: 0.25,
      outputPer1MUsd: 12.5,
    });

    const loaded = loadOverrides(file);
    const entry = loaded.get('custom-model');
    expect(entry).toBeDefined();
    expect(entry?.inputPer1M).toBe(asUsdMicros(2_500_000));
    expect(entry?.cacheReadPer1M).toBe(asUsdMicros(250_000));
    expect(entry?.outputPer1M).toBe(asUsdMicros(12_500_000));
    expect(entry?.source).toBe('override');

    const parentFiles = readdirSync(join(file, '..'));
    expect(parentFiles).toEqual(['pricing-overrides.json']);
  });
});

describe('asUsdMicros', () => {
  test('rejects negative and non-finite values with RangeError', () => {
    expect(asUsdMicros(0)).toBe(0 as never);
    expect(asUsdMicros(1.6)).toBe(2 as never);
    expect(() => asUsdMicros(-1)).toThrow(RangeError);
    expect(() => asUsdMicros(-0.01)).toThrow(RangeError);
    expect(() => asUsdMicros(Number.NaN)).toThrow(RangeError);
    expect(() => asUsdMicros(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => asUsdMicros(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('PricingService', () => {
  test('dedupes concurrent refreshes and merges feeds with OpenRouter precedence', async () => {
    const dir = makeTempDir();
    const db = new Database(':memory:');
    db.run(`
      CREATE TABLE pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE pricing_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    let openRouterCalls = 0;
    let liteLlmCalls = 0;
    const fakeFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      await Bun.sleep(15);
      if (url.includes('openrouter.ai')) {
        openRouterCalls += 1;
        return Response.json({
          data: [
            {
              id: 'google/gemini-2.5-pro',
              pricing: {
                prompt: '0.000002',
                input_cache_read: '0.0000002',
                completion: '0.000012',
              },
            },
          ],
        });
      }
      liteLlmCalls += 1;
      return Response.json({
        'gemini-2.5-pro': {
          input_cost_per_token: 0.000009,
          output_cost_per_token: 0.00009,
        },
        'litellm-only-model': {
          input_cost_per_token: 0.000001,
          output_cost_per_token: 0.000002,
        },
      });
    }) as typeof fetch;

    const service = new PricingService(db, join(dir, 'overrides.json'), {
      ttlHours: 24,
      fetchImpl: fakeFetch,
    });
    expect(service.getMeta().isStale).toBe(true);

    const [r1, r2] = await Promise.all([
      service.refreshIfStale(),
      service.refreshIfStale(),
    ]);
    expect(r1).toBe(true);
    expect(r2).toBe(true);
    expect(openRouterCalls).toBe(1);
    expect(liteLlmCalls).toBe(1);
    expect(service.getMeta().isStale).toBe(false);
    expect(service.getMeta().lastSource).toBe('openrouter');

    const pro = service.resolve(asModelId('gemini-2.5-pro'));
    expect(pro.status).toBe('exact');
    if (pro.status === 'exact') {
      expect(pro.price.source).toBe('openrouter');
      expect(pro.price.inputPer1M).toBe(asUsdMicros(2_000_000));
    }
    const onlyLite = service.resolve(asModelId('litellm-only-model'));
    expect(onlyLite.status).toBe('exact');

    expect(await service.refreshIfStale()).toBe(false);
    expect(openRouterCalls).toBe(1);

    db.close();
  });

  test('preserves cache and records error when all feeds fail', async () => {
    const dir = makeTempDir();
    const db = new Database(':memory:');
    db.run(`
      CREATE TABLE pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE pricing_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    const failingFetch = (async () =>
      new Response('boom', { status: 503 })) as unknown as typeof fetch;

    const service = new PricingService(db, join(dir, 'overrides.json'), {
      fetchImpl: failingFetch,
    });
    expect(await service.refreshIfStale({ force: true })).toBe(false);
    expect(service.getMeta().lastError).toContain('HTTP 503');
    expect(service.getMeta().lastAttemptAt).not.toBeNull();
    expect(service.getMeta().lastSuccessAt).toBeNull();
    db.close();
  });

  test('retains error and source on partial feed failure and clears error when both succeed', async () => {
    const dir = makeTempDir();
    const db = new Database(':memory:');
    db.run(`
      CREATE TABLE pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE pricing_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    let failOpenRouter = true;
    const partialFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('openrouter.ai')) {
        if (failOpenRouter) return new Response('or down', { status: 500 });
        return Response.json({
          data: [
            {
              id: 'google/gemini-2.5-pro',
              pricing: {
                prompt: '0.000002',
                input_cache_read: '0.0000002',
                completion: '0.00001',
              },
            },
          ],
        });
      }
      return Response.json({
        'litellm-model': {
          input_cost_per_token: 0.000001,
          output_cost_per_token: 0.000002,
        },
      });
    }) as typeof fetch;

    const service = new PricingService(db, join(dir, 'overrides.json'), {
      fetchImpl: partialFetch,
    });
    expect(await service.refreshIfStale({ force: true })).toBe(true);
    expect(service.getMeta().lastSource).toBe('litellm');
    expect(service.getMeta().lastError).toContain('HTTP 500');
    expect(service.resolve(asModelId('litellm-model')).status).toBe('exact');

    failOpenRouter = false;
    expect(await service.refreshIfStale({ force: true })).toBe(true);
    expect(service.getMeta().lastSource).toBe('openrouter');
    expect(service.getMeta().lastError).toBeNull();
    db.close();
  });
});
