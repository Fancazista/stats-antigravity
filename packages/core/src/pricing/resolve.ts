import { asNonEmptyString, isRecord, parseNonNegativeNumber } from '../internal/parse.ts';
import { isSentinelModel } from '../shared.ts';
import {
  asCanonicalModelId,
  asUsdMicros,
  type ModelId,
  type ModelPrice,
  type PriceResolution,
  type PriceSource,
  type TokenUsage,
  type UsdMicros,
} from '../types.ts';

export { isSentinelModel };

export const MICROS_PER_USD = 1_000_000;
const PER_TOKEN_TO_MICROS_PER_1M = 1_000_000_000_000;
export const SEED_UPDATED_AT = '2026-01-01T00:00:00Z';

function seedEntry(
  canonicalId: string,
  input: number,
  cacheRead: number,
  output: number,
): readonly [string, ModelPrice] {
  return [
    canonicalId,
    {
      canonicalId: asCanonicalModelId(canonicalId),
      inputPer1M: asUsdMicros(input * MICROS_PER_USD),
      cacheReadPer1M: asUsdMicros(cacheRead * MICROS_PER_USD),
      outputPer1M: asUsdMicros(output * MICROS_PER_USD),
      source: 'seed',
      updatedAt: SEED_UPDATED_AT,
    },
  ];
}

export const SEED_PRICES: ReadonlyMap<string, ModelPrice> = new Map<string, ModelPrice>([
  seedEntry('gemini-helium', 1.5, 0.075, 7.5),
  seedEntry('gemini-4-hydrogen', 1.5, 0.075, 7.5),
  seedEntry('gemini-4-neon', 3.0, 0.15, 15.0),
  seedEntry('gemini-4-carbon', 4.0, 0.2, 20.0),
  seedEntry('gemini-2.5-pro', 1.25, 0.125, 10.0),
  seedEntry('gemini-2.5-flash', 0.3, 0.03, 2.5),
  seedEntry('gemini-2.5-flash-lite', 0.1, 0.01, 0.4),
  seedEntry('gemini-2.0-flash', 0.1, 0.025, 0.4),
  seedEntry('claude-opus-4', 15.0, 1.5, 75.0),
  seedEntry('claude-sonnet-4', 3.0, 0.3, 15.0),
  seedEntry('claude-3-7-sonnet', 3.0, 0.3, 15.0),
  seedEntry('claude-3-5-sonnet', 3.0, 0.3, 15.0),
  seedEntry('claude-3-5-haiku', 0.8, 0.08, 4.0),
  seedEntry('gpt-4o', 2.5, 1.25, 10.0),
  seedEntry('gpt-4o-mini', 0.15, 0.075, 0.6),
  seedEntry('gpt-4.1', 2.0, 0.5, 8.0),
  seedEntry('o3', 2.0, 0.5, 8.0),
  seedEntry('o4-mini', 1.1, 0.275, 4.4),
]);

const TIER_SUFFIXES = [
  '-tiered-xhigh',
  '-tiered-high',
  '-tiered-medium',
  '-tiered-low',
  '-xhigh',
  '-high',
  '-medium',
  '-low',
  '-preview',
  '-latest',
] as const;

const NON_CHAT_LITELLM_MODES = new Set([
  'embedding',
  'image_generation',
  'audio_transcription',
  'audio_speech',
  'rerank',
  'moderation',
]);

const PRIMARY_PROVIDER_PREFIXES = ['google/', 'anthropic/', 'openai/', 'gemini/'];

export function normalizeModelId(raw: string): string {
  return raw.trim().toLowerCase();
}

function stripTierSuffixes(modelId: string): string {
  let current = modelId;
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of TIER_SUFFIXES) {
      if (current.length > suffix.length && current.endsWith(suffix)) {
        current = current.slice(0, -suffix.length);
        changed = true;
        break;
      }
    }
  }
  return current;
}

function lookupInMap(
  map: ReadonlyMap<string, ModelPrice>,
  normalized: string,
  stripped: string,
  directResult: 'exact' | 'seed' = 'exact',
): PriceResolution | null {
  const direct = map.get(normalized);
  if (direct) {
    return directResult === 'seed'
      ? { status: 'fallback', price: direct, reason: 'seed' }
      : { status: 'exact', price: direct, matchedVia: 'direct' };
  }

  if (stripped !== normalized) {
    const byStripped = map.get(stripped);
    if (byStripped) {
      return { status: 'fallback', price: byStripped, reason: 'tier-stripped' };
    }
  }

  return null;
}

export function resolvePrice(
  model: ModelId,
  catalog: ReadonlyMap<string, ModelPrice>,
  overrides: ReadonlyMap<string, ModelPrice>,
): PriceResolution {
  if (isSentinelModel(model)) {
    return { status: 'unpriced', model };
  }

  const normalized = normalizeModelId(model);
  const stripped = stripTierSuffixes(normalized);

  return (
    lookupInMap(overrides, normalized, stripped) ??
    lookupInMap(catalog, normalized, stripped) ??
    lookupInMap(SEED_PRICES, normalized, stripped, 'seed') ??
    { status: 'unpriced', model }
  );
}

export function calculateCostMicros(tokens: TokenUsage, price: ModelPrice): UsdMicros {
  return asUsdMicros(
    (tokens.input * price.inputPer1M +
      tokens.cacheRead * price.cacheReadPer1M +
      tokens.output * price.outputPer1M) /
      MICROS_PER_USD,
  );
}

export function calculateCacheSavedMicros(tokens: TokenUsage, price: ModelPrice): UsdMicros {
  const savedPer1M = Math.max(0, price.inputPer1M - price.cacheReadPer1M);
  return asUsdMicros((tokens.cacheRead * savedPer1M) / MICROS_PER_USD);
}

function addWithBareAlias(
  target: Map<string, ModelPrice>,
  rawId: string,
  inputPer1M: UsdMicros,
  cacheReadPer1M: UsdMicros,
  outputPer1M: UsdMicros,
  source: PriceSource,
  updatedAt: string,
): void {
  const fullId = normalizeModelId(rawId);
  target.set(fullId, {
    canonicalId: asCanonicalModelId(fullId),
    inputPer1M,
    cacheReadPer1M,
    outputPer1M,
    source,
    updatedAt,
  });

  if (PRIMARY_PROVIDER_PREFIXES.some((prefix) => fullId.startsWith(prefix))) {
    const slashIdx = fullId.indexOf('/');
    const bareId = fullId.slice(slashIdx + 1);
    if (bareId && !target.has(bareId)) {
      target.set(bareId, {
        canonicalId: asCanonicalModelId(bareId),
        inputPer1M,
        cacheReadPer1M,
        outputPer1M,
        source,
        updatedAt,
      });
    }
  }
}

export function parseOpenRouterCatalog(payload: unknown, updatedAt: string): ModelPrice[] {
  if (!isRecord(payload)) {
    return [];
  }
  const data = payload.data;
  if (!Array.isArray(data)) return [];

  const result = new Map<string, ModelPrice>();
  for (const item of data) {
    if (!isRecord(item)) continue;
    const id = asNonEmptyString(item.id);
    if (!id || id.includes(':')) continue;
    if (!isRecord(item.pricing)) continue;

    const pricing = item.pricing;
    const prompt = parseNonNegativeNumber(pricing.prompt);
    const completion = parseNonNegativeNumber(pricing.completion);
    if (prompt === null || completion === null) continue;
    if (prompt === 0 && completion === 0) continue;

    const inputPer1M = asUsdMicros(prompt * PER_TOKEN_TO_MICROS_PER_1M);
    const outputPer1M = asUsdMicros(completion * PER_TOKEN_TO_MICROS_PER_1M);
    const cacheReadRaw = parseNonNegativeNumber(pricing.input_cache_read);
    const cacheReadPer1M =
      cacheReadRaw !== null
        ? asUsdMicros(cacheReadRaw * PER_TOKEN_TO_MICROS_PER_1M)
        : inputPer1M;

    addWithBareAlias(
      result,
      id,
      inputPer1M,
      cacheReadPer1M,
      outputPer1M,
      'openrouter',
      updatedAt,
    );
  }
  return [...result.values()];
}

export function parseLiteLLMCatalog(payload: unknown, updatedAt: string): ModelPrice[] {
  if (!isRecord(payload)) {
    return [];
  }

  const result = new Map<string, ModelPrice>();
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'sample_spec' || !key.trim()) continue;
    if (!isRecord(value)) continue;

    const row = value;
    if (typeof row.mode === 'string' && NON_CHAT_LITELLM_MODES.has(row.mode)) continue;

    const inputCost = parseNonNegativeNumber(row.input_cost_per_token);
    const outputCost = parseNonNegativeNumber(row.output_cost_per_token);
    if (inputCost === null || outputCost === null) continue;
    if (inputCost === 0 && outputCost === 0) continue;

    const inputPer1M = asUsdMicros(inputCost * PER_TOKEN_TO_MICROS_PER_1M);
    const outputPer1M = asUsdMicros(outputCost * PER_TOKEN_TO_MICROS_PER_1M);
    const cacheReadRaw = parseNonNegativeNumber(row.cache_read_input_token_cost);
    const cacheReadPer1M =
      cacheReadRaw !== null
        ? asUsdMicros(cacheReadRaw * PER_TOKEN_TO_MICROS_PER_1M)
        : inputPer1M;

    addWithBareAlias(
      result,
      key,
      inputPer1M,
      cacheReadPer1M,
      outputPer1M,
      'litellm',
      updatedAt,
    );
  }
  return [...result.values()];
}
