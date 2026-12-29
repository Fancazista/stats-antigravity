import { SESSION_SURFACES } from '@stats-antigravity/core/shared';
import type { ModelId, SessionSurface } from '@stats-antigravity/core/types';
import {
  modelDisplayName,
  parseEnumOption,
  surfaceLabel,
} from '../format';
import type { TabId } from '../hooks/useDashboardData';
import type { FilterToggleKey } from '../hooks/useFilterState';
import { type FilterToggleItem, FiltersPopover } from './FiltersPopover';
import { CloseIcon, SearchIcon } from './Icons';

export type FilterMode = 'none' | 'scope-popover' | 'sessions-full';

export const TAB_FILTER_MODE: Record<TabId, FilterMode> = {
  overview: 'scope-popover',
  projects: 'scope-popover',
  sessions: 'sessions-full',
  telemetry: 'scope-popover',
  pricing: 'none',
};

const SURFACE_FILTER_OPTIONS = ['all', ...SESSION_SURFACES] as const;

interface ScopeSelectsProps {
  surface: SessionSurface | 'all';
  surfaceOptions: SessionSurface[];
  onSurfaceChange: (surface: SessionSurface | 'all') => void;
  model: string;
  availableModels: ModelId[];
  onModelChange: (model: string) => void;
  hideModelSelect?: boolean;
  projectId: string;
  availableProjects: Array<{ id: string; name: string }>;
  onProjectIdChange: (projectId: string) => void;
}

function ScopeSelects({
  surface,
  surfaceOptions,
  onSurfaceChange,
  model,
  availableModels,
  onModelChange,
  hideModelSelect = false,
  projectId,
  availableProjects,
  onProjectIdChange,
}: ScopeSelectsProps) {
  return (
    <>
      <select
        className="filter-select"
        aria-label="Filter by source"
        value={surface}
        onChange={(e) => {
          const next = parseEnumOption(SURFACE_FILTER_OPTIONS, e.target.value);
          if (next) onSurfaceChange(next);
        }}
      >
        <option value="all">All sources</option>
        {surfaceOptions.map((s) => (
          <option key={s} value={s}>
            {surfaceLabel(s)}
          </option>
        ))}
      </select>

      {!hideModelSelect && (
        <select
          className="filter-select"
          aria-label="Filter by model"
          value={model}
          onChange={(e) => onModelChange(e.target.value)}
        >
          <option value="">All models</option>
          {availableModels.map((m) => (
            <option key={m} value={m}>
              {modelDisplayName(m)}
            </option>
          ))}
        </select>
      )}

      <select
        className="filter-select"
        aria-label="Filter by project"
        value={projectId}
        onChange={(e) => onProjectIdChange(e.target.value)}
      >
        <option value="">All projects</option>
        {availableProjects.map((p) => (
          <option key={p.id} value={p.id} title={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </>
  );
}

interface ScopeBarProps extends ScopeSelectsProps {
  mode: FilterMode;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onClearSearch: () => void;
  includeSubagents: boolean;
  includeSideQuestions: boolean;
  hasErrors: boolean;
  onlyUnread: boolean;
  onToggleChange: (key: FilterToggleKey, checked: boolean) => void;
  advancedCount: number;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  showRefreshDot: boolean;
}

export function ScopeBar({
  mode,
  surface,
  surfaceOptions,
  onSurfaceChange,
  model,
  availableModels,
  onModelChange,
  hideModelSelect = false,
  projectId,
  availableProjects,
  onProjectIdChange,
  searchInput,
  onSearchInputChange,
  onClearSearch,
  includeSubagents,
  includeSideQuestions,
  hasErrors,
  onlyUnread,
  onToggleChange,
  advancedCount,
  hasActiveFilters,
  onClearFilters,
  showRefreshDot,
}: ScopeBarProps) {
  const toggles: FilterToggleItem[] = [
    { key: 'includeSubagents', label: 'Subagents', checked: includeSubagents },
    { key: 'includeSideQuestions', label: 'Side questions', checked: includeSideQuestions },
    { key: 'hasErrors', label: 'Errors only', checked: hasErrors },
    { key: 'onlyUnread', label: 'Unread', checked: onlyUnread },
  ];

  const selects = (
    <ScopeSelects
      surface={surface}
      surfaceOptions={surfaceOptions}
      onSurfaceChange={onSurfaceChange}
      model={model}
      availableModels={availableModels}
      onModelChange={onModelChange}
      hideModelSelect={hideModelSelect}
      projectId={projectId}
      availableProjects={availableProjects}
      onProjectIdChange={onProjectIdChange}
    />
  );

  const resetTitle = searchInput.trim()
    ? 'Reset all filters, including session search'
    : 'Reset all filters';

  switch (mode) {
    case 'none':
      return null;
    case 'scope-popover':
      return (
        <div className="filter-bar scope-bar-popover">
          <div className="scope-desktop-selects">{selects}</div>
          <FiltersPopover
            toggles={toggles}
            activeCount={advancedCount}
            onToggleChange={onToggleChange}
            mobileSelects={selects}
          />
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title={resetTitle}
              onClick={onClearFilters}
            >
              Reset
            </button>
          )}
          {showRefreshDot && <span className="filter-refresh-dot" title="Updating" />}
        </div>
      );
    case 'sessions-full':
      return (
        <div className="filter-bar">
          <div className="search-wrap">
            <SearchIcon />
            <input
              type="text"
              className="search-input"
              placeholder="Search sessions"
              aria-label="Search sessions"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
            />
            {searchInput && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={onClearSearch}
              >
                <CloseIcon />
              </button>
            )}
          </div>
          {selects}
          {toggles.map((item) => (
            <label key={item.key} className={`toggle-pill ${item.checked ? 'is-active' : ''}`}>
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => onToggleChange(item.key, e.target.checked)}
              />
              <span>{item.label}</span>
            </label>
          ))}
          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClearFilters}>
              Reset
            </button>
          )}
          {showRefreshDot && <span className="filter-refresh-dot" title="Updating" />}
        </div>
      );
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
}
