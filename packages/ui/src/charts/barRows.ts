import { Fragment, createElement } from 'react';
import type { ModelBreakdown, ToolBreakdown } from '@stats-antigravity/core/types';
import {
  formatCount,
  formatPercent,
  formatTokens,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  resolutionBadge,
  totalTokens,
} from '../format';
import type { ModelBarMetric } from './chartUtils';
import type { BarRow } from './HorizontalBars';

interface ModelBarRowOptions {
  limit: number;
  metric?: ModelBarMetric;
  selectedModel?: string;
  onToggleModel?: (model: string) => void;
}

function modelCacheHitRate(tokens: { input: number; cacheRead: number }): number {
  const promptTotal = tokens.input + tokens.cacheRead;
  return promptTotal > 0 ? tokens.cacheRead / promptTotal : 0;
}

export function buildModelBarRows(
  models: ModelBreakdown[],
  options: ModelBarRowOptions,
): BarRow[] {
  const metric: ModelBarMetric = options.metric ?? 'tokens';
  const sumTokens = models.reduce((acc, m) => acc + totalTokens(m.tokens), 0);
  const sumCost = models.reduce((acc, m) => acc + m.costMicros, 0);

  const sorted = [...models].sort((a, b) => {
    switch (metric) {
      case 'tokens':
        return totalTokens(b.tokens) - totalTokens(a.tokens);
      case 'cost':
        return b.costMicros - a.costMicros;
      case 'cacheRate':
        return modelCacheHitRate(b.tokens) - modelCacheHitRate(a.tokens);
      default: {
        const _exhaustive: never = metric;
        return _exhaustive;
      }
    }
  });

  return sorted.slice(0, options.limit).map((m) => {
    const sentinel = isSentinelModel(m.model);
    const badge = sentinel ? null : resolutionBadge(m.resolution);
    const tok = totalTokens(m.tokens);
    const cacheRate = modelCacheHitRate(m.tokens);
    const costText = sentinel
      ? 'N/A'
      : m.resolution.status === 'unpriced'
        ? 'Unpriced'
        : formatUsdMicros(m.costMicros);
    const tokenShare = sumTokens > 0 ? `${((tok / sumTokens) * 100).toFixed(0)}%` : '0%';
    const costShare = sumCost > 0 ? `${((m.costMicros / sumCost) * 100).toFixed(0)}%` : '0%';

    const value =
      metric === 'tokens'
        ? tok
        : metric === 'cost'
          ? m.costMicros
          : cacheRate;

    const segments =
      metric === 'tokens' && !sentinel && m.resolution.status !== 'unpriced'
        ? [
            { value: m.tokens.cacheRead, color: 'var(--chart-cache)', title: `Cache ${formatTokens(m.tokens.cacheRead)}` },
            { value: m.tokens.input, color: 'var(--chart-input)', title: `Input ${formatTokens(m.tokens.input)}` },
            { value: m.tokens.output, color: 'var(--chart-output)', title: `Output ${formatTokens(m.tokens.output)}` },
          ]
        : undefined;

    const meta =
      metric === 'cost'
        ? createElement(
            Fragment,
            null,
            createElement('span', { className: 'hbar-share' }, costShare),
            createElement('span', null, formatTokens(tok)),
            createElement('strong', null, costText),
          )
        : metric === 'cacheRate'
          ? createElement(
              Fragment,
              null,
              createElement('span', null, formatTokens(tok)),
              createElement('strong', null, formatPercent(cacheRate)),
            )
          : createElement(
              Fragment,
              null,
              createElement('span', { className: 'hbar-share' }, tokenShare),
              createElement('span', null, formatTokens(tok)),
              createElement('strong', null, costText),
            );

    return {
      key: m.model,
      label: modelDisplayName(m.model),
      title: m.model,
      mono: !sentinel,
      value,
      color: sentinel
        ? 'var(--chart-unknown)'
        : metric === 'cacheRate'
          ? 'var(--chart-cache)'
          : m.resolution.status === 'unpriced'
            ? 'var(--color-text-danger, var(--fb-text-danger))'
            : metric === 'cost'
              ? 'var(--chart-cost)'
              : 'var(--chart-input)',
      ...(segments ? { segments } : {}),
      badge: sentinel
        ? createElement('span', { className: 'badge badge-neutral' }, 'excluded')
        : badge
          ? createElement('span', { className: `badge badge-${badge.kind}` }, badge.label)
          : null,
      meta,
      ...(options.selectedModel !== undefined ? { selected: options.selectedModel === m.model } : {}),
      ...(options.onToggleModel ? { onClick: () => options.onToggleModel?.(m.model) } : {}),
    };
  });
}

export function buildToolBarRows(tools: ToolBreakdown[], limit: number): BarRow[] {
  return tools.slice(0, limit).map((t) => ({
    key: t.name,
    label: t.name,
    mono: true,
    value: t.calls,
    color: 'var(--chart-cache)',
    meta: createElement(
      Fragment,
      null,
      createElement('strong', null, formatCount(t.calls)),
      createElement(
        'span',
        null,
        `${formatCount(t.sessions)} ${t.sessions === 1 ? 'session' : 'sessions'}`,
      ),
    ),
  }));
}
