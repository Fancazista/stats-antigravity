import { useRef, useState } from 'react';
import type { SessionSortField, SessionSurface } from '@stats-antigravity/core/types';
import {
  type DatePreset,
  formatCount,
  isSentinelModel,
  totalTokens,
} from './format';
import { CloseIcon, StatsMark } from './components/Icons';
import { ScopeBar, TAB_FILTER_MODE } from './components/ScopeBar';
import { SyncMenu } from './components/SyncMenu';
import { ProjectDetailDrawer } from './drawers/ProjectDetailDrawer';
import { SessionDetailDrawer } from './drawers/session/SessionDetailDrawer';
import { type TabId, useDashboardData } from './hooks/useDashboardData';
import { useFilterState } from './hooks/useFilterState';
import { type StatsClientHandlers, useStatsClient } from './hooks/useStatsClient';
import { OverviewTab } from './views/OverviewTab';
import { PricingTab } from './views/PricingTab';
import { ProjectsTab } from './views/ProjectsTab';
import { SessionsTab } from './views/SessionsTab';
import { TelemetryTab } from './views/TelemetryTab';

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'All' },
];

export function App() {
  const [tab, setTab] = useState<TabId>('overview');

  const [sort, setSort] = useState<SessionSortField>('lastEventAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [offset, setOffset] = useState(0);

  const filters = useFilterState(() => setOffset(0));

  const clientHandlersRef = useRef<StatsClientHandlers>({
    onToolInput: () => {},
    onToolResult: () => {},
    onToolError: () => {},
    onFallbackFetch: () => {},
  });

  const { connected, connectError, callTool, markHydrated } = useStatsClient(clientHandlersRef);

  const data = useDashboardData({
    connected,
    tab,
    filter: filters.filter,
    filterKey: filters.filterKey,
    sort,
    sortDir,
    offset,
    callTool,
    markHydrated,
  });

  clientHandlersRef.current = {
    onToolInput: () => data.setOverviewLoading(true),
    onToolResult: data.hydrateOverview,
    onToolError: data.handleInitialError,
    onFallbackFetch: data.fetchCurrentOverview,
  };

  const handleSortChange = (nextSort: SessionSortField, nextDir: 'asc' | 'desc') => {
    setSort(nextSort);
    setSortDir(nextDir);
    setOffset(0);
  };

  if (connectError) {
    return (
      <div className="app-shell">
        <div className="empty-state" style={{ marginTop: 32 }}>
          <div className="brand-mark">
            <StatsMark />
          </div>
          <h2 className="empty-title">Host unavailable</h2>
          <p className="empty-desc">
            Open Stats from the Antigravity sidebar or side pane.
          </p>
          <div className="banner banner-danger" style={{ maxWidth: 480 }}>
            <span className="mono">{connectError}</span>
          </div>
        </div>
      </div>
    );
  }

  const { overview } = data;
  const filterMode = TAB_FILTER_MODE[tab];

  const surfaceOptions: SessionSurface[] = overview?.availableSurfaces.length
    ? overview.availableSurfaces
    : ['app', 'cli', 'ide'];

  const realUnpricedModels = (overview?.cost.unpricedModels ?? []).filter(
    (m) => !isSentinelModel(m),
  );
  const totalTok = overview ? totalTokens(overview.tokens) : 0;
  const unpricedTok = overview ? totalTokens(overview.cost.unpricedTokens) : 0;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-mark">
            <StatsMark />
          </div>
          <h1 className="app-title">Stats</h1>
        </div>

        <div className="header-actions">
          <div className="segmented" role="group" aria-label="Date range">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`segmented-btn ${filters.values.datePreset === preset.id ? 'is-active' : ''}`}
                onClick={() => filters.setDatePreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <SyncMenu
            pricingStatus={overview?.pricingStatus}
            indexedAt={overview?.indexedAt}
            indexDurationMs={overview?.indexDurationMs}
            connected={connected}
            refreshingPrices={data.refreshingPrices}
            reindexing={data.reindexing}
            onRefreshPrices={data.handleRefreshPrices}
            onReindex={data.handleReindex}
          />
        </div>
      </header>

      {data.error && (
        <div className="banner banner-danger" role="alert">
          <div className="banner-body">
            <span>{data.error}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Dismiss error"
            onClick={() => data.setError(null)}
          >
            <CloseIcon />
          </button>
        </div>
      )}

      <nav className="tabs" role="tablist" aria-label="Stats views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          className={`tab-btn ${tab === 'overview' ? 'is-active' : ''}`}
          onClick={() => setTab('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'projects'}
          className={`tab-btn ${tab === 'projects' ? 'is-active' : ''}`}
          onClick={() => setTab('projects')}
        >
          <span>Projects</span>
          {overview && (
            <span className="tab-count num">{formatCount(overview.availableProjects.length)}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sessions'}
          className={`tab-btn ${tab === 'sessions' ? 'is-active' : ''}`}
          onClick={() => setTab('sessions')}
        >
          <span>Sessions</span>
          {overview && <span className="tab-count num">{formatCount(overview.totalSessions)}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'telemetry'}
          className={`tab-btn ${tab === 'telemetry' ? 'is-active' : ''}`}
          onClick={() => setTab('telemetry')}
        >
          Telemetry
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pricing'}
          className={`tab-btn ${tab === 'pricing' ? 'is-active' : ''}`}
          onClick={() => setTab('pricing')}
        >
          <span>Pricing</span>
          {realUnpricedModels.length > 0 && (
            <span className="tab-dot" title="Unpriced models present" />
          )}
        </button>
      </nav>

      {filterMode !== 'none' && (
        <ScopeBar
          mode={filterMode}
          surface={filters.values.surface}
          surfaceOptions={surfaceOptions}
          onSurfaceChange={filters.setSurface}
          model={filters.values.model}
          availableModels={overview?.availableModels ?? []}
          onModelChange={filters.setModel}
          hideModelSelect={tab === 'overview'}
          projectId={filters.values.projectId}
          availableProjects={overview?.availableProjects ?? []}
          onProjectIdChange={filters.setProjectId}
          searchInput={filters.searchInput}
          onSearchInputChange={filters.setSearchInput}
          onClearSearch={filters.clearSearch}
          includeSubagents={filters.values.includeSubagents}
          includeSideQuestions={filters.values.includeSideQuestions}
          hasErrors={filters.values.hasErrors}
          onlyUnread={filters.values.onlyUnread}
          onToggleChange={filters.setToggle}
          advancedCount={filters.advancedCount}
          hasActiveFilters={filters.hasActiveFilters}
          onClearFilters={filters.clearAll}
          showRefreshDot={Boolean(data.anyRefreshing && overview)}
        />
      )}

      {tab === 'overview' && (
        <OverviewTab
          overview={overview}
          loading={data.overviewLoading}
          totalTok={totalTok}
          unpricedTok={unpricedTok}
          realUnpricedModels={realUnpricedModels}
          selectedModel={filters.values.model}
          onToggleModel={filters.toggleModel}
          hasActiveFilters={filters.hasActiveFilters}
          onClearFilters={filters.clearAll}
          onOpenPricing={() => setTab('pricing')}
        />
      )}

      {tab === 'projects' && (
        <ProjectsTab
          data={data.projectsData}
          loading={data.projectsLoading}
          onSelectProject={data.openProjectDetail}
          hasActiveFilters={filters.hasActiveFilters}
          onClearFilters={filters.clearAll}
        />
      )}

      {tab === 'sessions' && (
        <SessionsTab
          data={data.sessionsData}
          loading={data.sessionsLoading}
          sort={sort}
          sortDir={sortDir}
          onSortChange={handleSortChange}
          onPageChange={setOffset}
          onSelectSession={data.openSessionDetail}
          hasActiveFilters={filters.hasActiveFilters}
          onClearFilters={filters.clearAll}
        />
      )}

      {tab === 'telemetry' && (
        <TelemetryTab
          telemetry={data.telemetryData}
          reliability={data.reliabilityData}
          loading={data.telemetryLoading}
          error={data.telemetryError}
        />
      )}

      {tab === 'pricing' &&
        (overview ? (
          <PricingTab
            pricingStatus={overview.pricingStatus}
            refreshingPrices={data.refreshingPrices}
            onRefreshPrices={data.handleRefreshPrices}
            onSaveOverride={data.handleSaveOverride}
            onExportReport={data.handleExportReport}
          />
        ) : (
          <div className="skeleton" style={{ height: 260 }} />
        ))}

      {data.selectedProjectId && (
        <ProjectDetailDrawer
          detail={data.projectDetail}
          loading={data.projectDetailLoading}
          error={data.projectDetailError}
          isTopmost={!data.selectedSessionId}
          schemaBoundaries={overview?.schemaBoundaries ?? []}
          onClose={data.closeProjectDetail}
          onSelectSession={data.openSessionDetail}
        />
      )}

      {data.selectedSessionId && (
        <SessionDetailDrawer
          detail={data.sessionDetail}
          loading={data.detailLoading}
          error={data.detailError}
          extras={data.sessionExtras}
          extrasLoading={data.extrasLoading}
          extrasError={data.extrasError}
          onLoadFullTurn={data.loadFullTurn}
          onClose={data.closeDetail}
          onSelectSession={data.openSessionDetail}
        />
      )}
    </div>
  );
}
