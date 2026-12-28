import { useEffect, useMemo, useRef, useState } from 'react';
import type { SessionSortField, SessionSurface } from '@stats-antigravity/core/types';
import {
  type DatePreset,
  formatCount,
  formatRelativeTime,
  isSentinelModel,
  totalTokens,
} from './format';
import type { ChartMetric } from './charts/chartUtils';
import { FilterBar } from './components/FilterBar';
import {
  CloseIcon,
  DatabaseIcon,
  RefreshIcon,
  StatsMark,
} from './components/Icons';
import { ProjectDetailDrawer } from './drawers/ProjectDetailDrawer';
import { SessionDetailDrawer } from './drawers/session/SessionDetailDrawer';
import { type TabId, useDashboardData } from './hooks/useDashboardData';
import { type StatsClientHandlers, useStatsClient } from './hooks/useStatsClient';
import { buildFilter, hasActiveFilterValues } from './mcp/client';
import { OverviewTab } from './views/OverviewTab';
import { PricingTab } from './views/PricingTab';
import { ProjectsTab } from './views/ProjectsTab';
import { SessionsTab } from './views/SessionsTab';
import { TelemetryTab } from './views/TelemetryTab';

const SEARCH_DEBOUNCE_MS = 250;

export function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('tokens');

  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [surface, setSurface] = useState<SessionSurface | 'all'>('all');
  const [model, setModel] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [includeSubagents, setIncludeSubagents] = useState(true);
  const [includeSideQuestions, setIncludeSideQuestions] = useState(true);
  const [hasErrors, setHasErrors] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [sort, setSort] = useState<SessionSortField>('lastEventAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [offset, setOffset] = useState(0);

  const prevSearchRef = useRef(searchInput);
  useEffect(() => {
    if (prevSearchRef.current === searchInput) return;
    prevSearchRef.current = searchInput;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setOffset(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filterValues = useMemo(
    () => ({
      datePreset,
      surface,
      model,
      projectId,
      includeSubagents,
      includeSideQuestions,
      hasErrors,
      onlyUnread,
      search: debouncedSearch,
    }),
    [
      datePreset,
      surface,
      model,
      projectId,
      includeSubagents,
      includeSideQuestions,
      hasErrors,
      onlyUnread,
      debouncedSearch,
    ],
  );

  const filter = useMemo(() => buildFilter(filterValues), [filterValues]);
  const filterKey = useMemo(() => JSON.stringify(filter), [filter]);
  const hasActiveFilters = hasActiveFilterValues(filterValues);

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
    filter,
    filterKey,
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

  const clearFilters = () => {
    setDatePreset('all');
    setSurface('all');
    setModel('');
    setProjectId('');
    setIncludeSubagents(true);
    setIncludeSideQuestions(true);
    setHasErrors(false);
    setOnlyUnread(false);
    setSearchInput('');
    setDebouncedSearch('');
    setOffset(0);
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
  const pricing = overview?.pricingStatus;
  const freshnessText = pricing
    ? pricing.lastSource
      ? `${pricing.lastSource}, ${pricing.lastSuccessAt ? formatRelativeTime(pricing.lastSuccessAt) : 'offline'}`
      : 'Offline'
    : 'Loading...';
  const freshnessClass = pricing?.lastError
    ? 'is-error'
    : pricing?.isStale || pricing?.lastSource === 'seed'
      ? 'is-stale'
      : '';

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
          <span
            className={`freshness-pill ${freshnessClass}`}
            title={
              pricing?.lastError
                ? `Pricing failed. ${pricing.lastError}`
                : pricing?.lastSuccessAt
                  ? `Updated ${pricing.lastSuccessAt}`
                  : 'Using seed prices'
            }
          >
            <span className="freshness-dot" />
            <span>{freshnessText}</span>
          </span>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn"
            disabled={!connected || data.refreshingPrices}
            onClick={data.handleRefreshPrices}
          >
            <RefreshIcon spinning={data.refreshingPrices} />
            <span>{data.refreshingPrices ? 'Refreshing...' : 'Refresh prices'}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={!connected || data.reindexing}
            onClick={data.handleReindex}
          >
            <DatabaseIcon spinning={data.reindexing} />
            <span>{data.reindexing ? 'Indexing...' : 'Reindex'}</span>
          </button>
        </div>
      </header>

      <FilterBar
        datePreset={datePreset}
        onDatePresetChange={(next) => {
          setDatePreset(next);
          setOffset(0);
        }}
        surface={surface}
        surfaceOptions={surfaceOptions}
        onSurfaceChange={(next) => {
          setSurface(next);
          setOffset(0);
        }}
        model={model}
        availableModels={overview?.availableModels ?? []}
        onModelChange={(next) => {
          setModel(next);
          setOffset(0);
        }}
        projectId={projectId}
        availableProjects={overview?.availableProjects ?? []}
        onProjectIdChange={(next) => {
          setProjectId(next);
          setOffset(0);
        }}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onClearSearch={() => {
          setSearchInput('');
          setDebouncedSearch('');
        }}
        includeSubagents={includeSubagents}
        onIncludeSubagentsChange={(checked) => {
          setIncludeSubagents(checked);
          setOffset(0);
        }}
        includeSideQuestions={includeSideQuestions}
        onIncludeSideQuestionsChange={(checked) => {
          setIncludeSideQuestions(checked);
          setOffset(0);
        }}
        hasErrors={hasErrors}
        onHasErrorsChange={(checked) => {
          setHasErrors(checked);
          setOffset(0);
        }}
        onlyUnread={onlyUnread}
        onOnlyUnreadChange={(checked) => {
          setOnlyUnread(checked);
          setOffset(0);
        }}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
        showRefreshDot={Boolean(data.anyRefreshing && overview)}
      />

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

      {tab === 'overview' && (
        <OverviewTab
          overview={overview}
          loading={data.overviewLoading}
          totalTok={totalTok}
          unpricedTok={unpricedTok}
          realUnpricedModels={realUnpricedModels}
          chartMetric={chartMetric}
          onChartMetricChange={setChartMetric}
          selectedModel={model}
          onToggleModel={(m) => {
            setModel((prev) => (prev === m ? '' : m));
            setOffset(0);
          }}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          onOpenPricing={() => setTab('pricing')}
        />
      )}

      {tab === 'projects' && (
        <ProjectsTab
          data={data.projectsData}
          loading={data.projectsLoading}
          onSelectProject={data.openProjectDetail}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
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
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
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
