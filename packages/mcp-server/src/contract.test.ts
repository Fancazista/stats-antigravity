import { describe, expect, test } from 'bun:test';
import { asConversationId, asModelId, asUsdMicros, type OverviewResult } from '@stats-antigravity/core';
import {
  formatCount,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  totalTokens,
} from '@stats-antigravity/core/shared';
import { parseCliOptions } from './cli.ts';
import {
  MAX_SESSIONS_LIMIT,
  TOOL_NAMES,
  listSessionsInputSchema,
  parseToolOutput,
  priceOverrideInputSchema,
  toStatsFilter,
} from './contract.ts';
import { compactOverviewForTrajectory, formatOverviewSummary } from './format.ts';

function sampleOverview(overrides?: Partial<OverviewResult>): OverviewResult {
  return {
    totalSessions: 4,
    totalTurns: 12,
    totalErrors: 2,
    nonZeroExitCount: 1,
    activeMs: 60_000,
    unattributedTokens: 0,
    checkpointTokens: 0,
    thinkingChars: 0,
    mediaCount: 0,
    activeDayStreak: 2,
    dateRange: { from: '2026-12-01', to: '2026-12-02' },
    tokens: { input: 1000, cacheRead: 500, output: 200 },
    cacheHitRate: 1 / 3,
    cost: {
      pricedUsdMicros: asUsdMicros(1_500_000),
      cacheUsdSavedMicros: asUsdMicros(250_000),
      unpricedTokens: { input: 0, cacheRead: 0, output: 0 },
      unpricedModels: [asModelId('unknown-model')],
      unattributedTokens: 0,
      checkpointTokens: 0,
    },
    daily: [],
    dailyByModel: [],
    subagentSessions: 0,
    models: [],
    tools: [],
    surfaces: [],
    heatmap: [],
    schemaBoundaries: [],
    availableModels: [],
    availableProjects: [],
    availableSurfaces: [],
    pricingStatus: {
      models: [],
      catalogSize: 0,
      lastAttemptAt: null,
      lastSuccessAt: null,
      lastSource: null,
      lastError: null,
      ttlHours: 24,
      isStale: true,
    },
    indexedAt: '2026-12-02T00:00:00Z',
    indexDurationMs: 12,
    ...overrides,
  };
}

describe('parseCliOptions', () => {
  test('supports --flag=value and --flag value forms while ignoring unknown args', () => {
    expect(
      parseCliOptions([
        '--data-dir=/tmp/data',
        '--antigravity-dir',
        '/tmp/ag',
        '--ui-html=/tmp/app.html',
        '--unknown',
        'ignored',
      ]),
    ).toEqual({
      dataDir: '/tmp/data',
      antigravityDir: '/tmp/ag',
      uiHtml: '/tmp/app.html',
    });
  });

  test('ignores missing or empty values', () => {
    expect(parseCliOptions(['--data-dir', '--antigravity-dir=', '--ui-html'])).toEqual({});
  });
});

describe('toStatsFilter', () => {
  test('returns undefined for undefined input and brands model IDs', () => {
    expect(toStatsFilter(undefined)).toBeUndefined();
    expect(
      toStatsFilter({
        from: '2026-12-01',
        model: ['gemini-4-neon-low'],
        hasErrors: true,
      }),
    ).toEqual({
      from: '2026-12-01',
      model: [asModelId('gemini-4-neon-low')],
      hasErrors: true,
    });
  });
});

describe('format helpers', () => {
  test('formats overview summary cleanly', () => {
    const text = formatOverviewSummary(sampleOverview());
    expect(text).toContain('Stats (2026-12-01 to 2026-12-02): 4 sessions, 12 turns, 2 errors, 1 non-zero exits.');
    expect(text).toContain('Tokens: 1,700 total');
    expect(text).toContain('Estimated API cost $1.50, cache saved $0.25 (1 unpriced model).');
  });

  test('passes small overview through untouched', () => {
    const overview = sampleOverview();
    expect(compactOverviewForTrajectory(overview)).toBe(overview);
  });
});

describe('shared helpers and contract', () => {
  test('core/shared helpers handle sentinels and formatting', () => {
    expect(isSentinelModel(' __CHECKPOINT__ ')).toBe(true);
    expect(isSentinelModel('__unattributed__')).toBe(true);
    expect(isSentinelModel('gemini-2.5-pro')).toBe(false);
    expect(modelDisplayName(' __UNATTRIBUTED__ ')).toBe('Unattributed');
    expect(modelDisplayName('__checkpoint__')).toBe('Checkpoints');
    expect(modelDisplayName('gemini-2.5-pro')).toBe('gemini-2.5-pro');
    expect(totalTokens({ input: 10, cacheRead: 20, output: 30 })).toBe(60);
    expect(formatCount(1234.6)).toBe('1,235');
    expect(formatUsdMicros(125_000_000, { compact: true })).toBe('$125');
    expect(formatUsdMicros(5_000)).toBe('$0.0050');
  });

  test('validates overview and discriminated FullTurnResult payloads', () => {
    const overview = sampleOverview();
    expect(parseToolOutput(TOOL_NAMES.app_get_overview, overview)).toEqual(overview);

    const foundTurn = {
      conversationId: asConversationId('sess-1'),
      stepIndex: 3,
      found: true as const,
      source: 'transcript_full' as const,
      raw: { step_index: 3, text: 'ok' },
    };
    expect(parseToolOutput(TOOL_NAMES.app_get_turn_full, foundTurn)).toEqual(foundTurn);

    const missingTurn = {
      conversationId: asConversationId('sess-1'),
      stepIndex: 9,
      found: false as const,
      source: 'none' as const,
      raw: null,
    };
    expect(parseToolOutput(TOOL_NAMES.app_get_turn_full, missingTurn)).toEqual(missingTurn);

    expect(() =>
      parseToolOutput(TOOL_NAMES.app_get_turn_full, {
        ...foundTurn,
        raw: null,
      }),
    ).toThrow(/Invalid payload from app_get_turn_full/);

    expect(() =>
      parseToolOutput(TOOL_NAMES.app_get_turn_full, {
        ...missingTurn,
        source: 'transcript',
      }),
    ).toThrow(/Invalid payload from app_get_turn_full/);
  });

  test('enforces aligned session limit and price override bounds', () => {
    expect(MAX_SESSIONS_LIMIT).toBe(500);
    expect(listSessionsInputSchema.safeParse({ limit: 500 }).success).toBe(true);
    expect(listSessionsInputSchema.safeParse({ limit: 501 }).success).toBe(false);
    expect(
      priceOverrideInputSchema.parse({
        canonicalId: ' gemini-2.5-pro ',
        inputPer1MUsd: 1,
        cacheReadPer1MUsd: 0.1,
        outputPer1MUsd: 5,
      }).canonicalId,
    ).toBe('gemini-2.5-pro');
    expect(
      priceOverrideInputSchema.safeParse({
        canonicalId: 'gemini-2.5-pro',
        inputPer1MUsd: -1,
        cacheReadPer1MUsd: 0,
        outputPer1MUsd: 0,
      }).success,
    ).toBe(false);
  });
});
