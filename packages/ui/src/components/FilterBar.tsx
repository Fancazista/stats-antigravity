import { SESSION_SURFACES } from '@stats-antigravity/core/shared';
import type { ModelId, SessionSurface } from '@stats-antigravity/core/types';
import {
  type DatePreset,
  modelDisplayName,
  parseEnumOption,
  surfaceLabel,
} from '../format';
import { CloseIcon, SearchIcon } from './Icons';

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'All' },
];

const SURFACE_FILTER_OPTIONS = ['all', ...SESSION_SURFACES] as const;

interface FilterBarProps {
  datePreset: DatePreset;
  onDatePresetChange: (preset: DatePreset) => void;
  surface: SessionSurface | 'all';
  surfaceOptions: SessionSurface[];
  onSurfaceChange: (surface: SessionSurface | 'all') => void;
  model: string;
  availableModels: ModelId[];
  onModelChange: (model: string) => void;
  projectId: string;
  availableProjects: Array<{ id: string; name: string }>;
  onProjectIdChange: (projectId: string) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onClearSearch: () => void;
  includeSubagents: boolean;
  onIncludeSubagentsChange: (checked: boolean) => void;
  includeSideQuestions: boolean;
  onIncludeSideQuestionsChange: (checked: boolean) => void;
  hasErrors: boolean;
  onHasErrorsChange: (checked: boolean) => void;
  onlyUnread: boolean;
  onOnlyUnreadChange: (checked: boolean) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  showRefreshDot: boolean;
}

export function FilterBar({
  datePreset,
  onDatePresetChange,
  surface,
  surfaceOptions,
  onSurfaceChange,
  model,
  availableModels,
  onModelChange,
  projectId,
  availableProjects,
  onProjectIdChange,
  searchInput,
  onSearchInputChange,
  onClearSearch,
  includeSubagents,
  onIncludeSubagentsChange,
  includeSideQuestions,
  onIncludeSideQuestionsChange,
  hasErrors,
  onHasErrorsChange,
  onlyUnread,
  onOnlyUnreadChange,
  hasActiveFilters,
  onClearFilters,
  showRefreshDot,
}: FilterBarProps) {
  return (
    <div className="filter-bar">
      <div className="segmented" role="group" aria-label="Date range">
        {DATE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`segmented-btn ${datePreset === preset.id ? 'is-active' : ''}`}
            onClick={() => onDatePresetChange(preset.id)}
          >
            {preset.label}
          </button>
        ))}
      </div>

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

      <label className={`toggle-pill ${includeSubagents ? 'is-active' : ''}`}>
        <input
          type="checkbox"
          checked={includeSubagents}
          onChange={(e) => onIncludeSubagentsChange(e.target.checked)}
        />
        <span>Subagents</span>
      </label>

      <label className={`toggle-pill ${includeSideQuestions ? 'is-active' : ''}`}>
        <input
          type="checkbox"
          checked={includeSideQuestions}
          onChange={(e) => onIncludeSideQuestionsChange(e.target.checked)}
        />
        <span>Side questions</span>
      </label>

      <label className={`toggle-pill ${hasErrors ? 'is-active' : ''}`}>
        <input
          type="checkbox"
          checked={hasErrors}
          onChange={(e) => onHasErrorsChange(e.target.checked)}
        />
        <span>Errors only</span>
      </label>

      <label className={`toggle-pill ${onlyUnread ? 'is-active' : ''}`}>
        <input
          type="checkbox"
          checked={onlyUnread}
          onChange={(e) => onOnlyUnreadChange(e.target.checked)}
        />
        <span>Unread</span>
      </label>

      {hasActiveFilters && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClearFilters}>
          Reset
        </button>
      )}

      {showRefreshDot && <span className="filter-refresh-dot" title="Updating" />}
    </div>
  );
}
