import {
  formatCount,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  totalTokens,
} from '@stats-antigravity/core/shared';
import type {
  ErrorCategory,
  PriceResolution,
  ProjectRecord,
  SessionKind,
  SessionRecord,
  SessionSurface,
  UsdMicros,
} from '@stats-antigravity/core/types';

export {
  formatCount,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  totalTokens,
};

export type DatePreset = '7d' | '30d' | '90d' | 'all';

export function parseEnumOption<T extends string>(
  allowed: readonly T[],
  value: string,
): T | undefined {
  return allowed.find((item) => item === value);
}

export function formatTokens(count: number): string {
  const abs = Math.abs(count);
  if (abs >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(count / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `${(count / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(count));
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return 'N/A';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  if (ms < 3_600_000) {
    const mins = Math.floor(ms / 60_000);
    const secs = Math.floor((ms % 60_000) / 1000);
    return mins >= 10 || secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
  }
  const hrs = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRatePer1M(micros: UsdMicros): string {
  const usd = micros / 1_000_000;
  if (usd === 0) return '$0.00';
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

export function microsToUsdNumber(micros: UsdMicros): string {
  const usd = micros / 1_000_000;
  return Number.isInteger(usd) ? String(usd) : usd.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '0.0%';
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatShortDate(isoOrDay: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDay)) {
    const [, month, day] = isoOrDay.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(month) - 1;
    const label = months[mIdx] ?? month;
    return `${label} ${Number(day)}`;
  }
  const date = new Date(isoOrDay);
  if (Number.isNaN(date.getTime())) return isoOrDay;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'never';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return 'just now';
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return formatShortDate(iso);
}

export function localDayDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function projectLabel(projectId: string): string {
  const normalized = projectId.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || projectId;
}

export function isUnreadSession(session: SessionRecord): boolean {
  if (!session.lastUserViewAt) return false;
  const eventTs = Date.parse(session.lastEventAt);
  const viewTs = Date.parse(session.lastUserViewAt);
  if (Number.isNaN(eventTs) || Number.isNaN(viewTs)) {
    return session.lastEventAt > session.lastUserViewAt;
  }
  return eventTs > viewTs;
}

export type ResolutionBadgeKind = 'exact' | 'alias' | 'tier-stripped' | 'seed' | 'unpriced';

export function resolutionBadge(resolution: PriceResolution): {
  kind: ResolutionBadgeKind;
  label: string;
} {
  switch (resolution.status) {
    case 'exact':
      return resolution.matchedVia === 'alias'
        ? { kind: 'alias', label: 'alias' }
        : { kind: 'exact', label: 'exact' };
    case 'fallback':
      return resolution.reason === 'tier-stripped'
        ? { kind: 'tier-stripped', label: 'tier stripped' }
        : { kind: 'seed', label: 'seed' };
    case 'unpriced':
      return { kind: 'unpriced', label: 'unpriced' };
    default: {
      const _exhaustive: never = resolution;
      return _exhaustive;
    }
  }
}

export function surfaceLabel(surface: SessionSurface): string {
  switch (surface) {
    case 'app':
      return 'App';
    case 'cli':
      return 'CLI';
    case 'ide':
      return 'IDE';
    case 'unknown':
      return 'Unknown';
    default: {
      const _exhaustive: never = surface;
      return _exhaustive;
    }
  }
}

export function surfaceColor(surface: SessionSurface): string {
  switch (surface) {
    case 'app':
      return 'var(--chart-app)';
    case 'cli':
      return 'var(--chart-cli)';
    case 'ide':
      return 'var(--chart-ide)';
    case 'unknown':
      return 'var(--chart-unknown)';
    default: {
      const _exhaustive: never = surface;
      return _exhaustive;
    }
  }
}

export function sessionKindLabel(kind: SessionKind): string {
  switch (kind) {
    case 'root':
      return 'Root';
    case 'subagent':
      return 'Subagent';
    case 'side_question':
      return 'Side question';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function projectSourceLabel(source: ProjectRecord['source']): string {
  switch (source) {
    case 'registry':
      return 'Registry';
    case 'cli_workspace':
      return 'CLI workspace';
    case 'outside':
      return 'Outside';
    case 'unknown':
      return 'Unknown';
    default: {
      const _exhaustive: never = source;
      return _exhaustive;
    }
  }
}

export function errorCategoryLabel(category: ErrorCategory): string {
  switch (category) {
    case 'planner':
      return 'Planner';
    case 'tool_not_found':
      return 'Tool not found';
    case 'tool_permission':
      return 'Tool permission';
    case 'tool_other':
      return 'Tool other';
    case 'error_message':
      return 'Error message';
    case 'exit_code':
      return 'Exit code';
    case 'canceled':
      return 'Canceled';
    case 'invalid':
      return 'Invalid';
    default: {
      const _exhaustive: never = category;
      return _exhaustive;
    }
  }
}
