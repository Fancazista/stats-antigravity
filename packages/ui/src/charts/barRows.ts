import { Fragment, createElement } from 'react';
import type { ModelBreakdown, ToolBreakdown } from '@stats-antigravity/core/types';
import {
  formatCount,
  formatTokens,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  resolutionBadge,
  totalTokens,
} from '../format';
import type { BarRow } from './HorizontalBars';

interface ModelBarRowOptions {
  limit: number;
  selectedModel?: string;
  onToggleModel?: (model: string) => void;
}

export function buildModelBarRows(
  models: ModelBreakdown[],
  options: ModelBarRowOptions,
): BarRow[] {
  return models.slice(0, options.limit).map((m) => {
    const sentinel = isSentinelModel(m.model);
    const badge = sentinel ? null : resolutionBadge(m.resolution);
    const tok = totalTokens(m.tokens);
    const costText = sentinel
      ? 'N/A'
      : m.resolution.status === 'unpriced'
        ? 'Unpriced'
        : formatUsdMicros(m.costMicros);

    return {
      key: m.model,
      label: modelDisplayName(m.model),
      title: m.model,
      mono: !sentinel,
      value: tok,
      color: sentinel
        ? 'var(--chart-unknown)'
        : m.resolution.status === 'unpriced'
          ? 'var(--color-text-danger, var(--fb-text-danger))'
          : 'var(--chart-input)',
      badge: sentinel
        ? createElement('span', { className: 'badge badge-neutral' }, 'excluded')
        : badge
          ? createElement('span', { className: `badge badge-${badge.kind}` }, badge.label)
          : null,
      meta: createElement(
        Fragment,
        null,
        createElement('span', null, formatTokens(tok)),
        createElement('strong', null, costText),
      ),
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
