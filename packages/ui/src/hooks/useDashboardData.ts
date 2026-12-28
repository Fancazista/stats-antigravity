import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConversationId,
  ExportFormat,
  ExportScope,
  FullTurnResult,
  OverviewResult,
  PriceOverrideInput,
  ProjectDetailResult,
  ProjectsResult,
  ReliabilityResult,
  SessionDetailResult,
  SessionExtrasResult,
  SessionSortField,
  SessionsResult,
  StatsFilter,
  TelemetryResult,
} from '@stats-antigravity/core/types';
import {
  TOOL_NAMES,
  parseToolOutput,
} from '@stats-antigravity/mcp-server/contract';

export type TabId = 'overview' | 'projects' | 'sessions' | 'telemetry' | 'pricing';

type ReqChannel =
  | 'overview'
  | 'projects'
  | 'projectDetail'
  | 'sessions'
  | 'detail'
  | 'telemetry';

export const SESSIONS_PAGE_SIZE = 25;

interface UseDashboardDataOptions {
  connected: boolean;
  tab: TabId;
  filter: StatsFilter;
  filterKey: string;
  sort: SessionSortField;
  sortDir: 'asc' | 'desc';
  offset: number;
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  markHydrated: () => void;
}

export function useDashboardData({
  connected,
  tab,
  filter,
  filterKey,
  sort,
  sortDir,
  offset,
  callTool,
  markHydrated,
}: UseDashboardDataOptions) {
  const reqCountersRef = useRef<Record<ReqChannel, number>>({
    overview: 0,
    projects: 0,
    projectDetail: 0,
    sessions: 0,
    detail: 0,
    telemetry: 0,
  });

  const startReq = useCallback((channel: ReqChannel) => {
    const reqId = ++reqCountersRef.current[channel];
    return () => reqCountersRef.current[channel] === reqId;
  }, []);

  const cancelReq = useCallback((channel: ReqChannel) => {
    reqCountersRef.current[channel] += 1;
  }, []);

  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewResult | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [projectsData, setProjectsData] = useState<ProjectsResult | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const projectsVersionRef = useRef('');

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectDetail, setProjectDetail] = useState<ProjectDetailResult | null>(null);
  const [projectDetailLoading, setProjectDetailLoading] = useState(false);
  const [projectDetailError, setProjectDetailError] = useState<string | null>(null);

  const [sessionsData, setSessionsData] = useState<SessionsResult | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const sessionsVersionRef = useRef('');

  const [selectedSessionId, setSelectedSessionId] = useState<ConversationId | null>(null);
  const [sessionDetail, setSessionDetail] = useState<SessionDetailResult | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sessionExtras, setSessionExtras] = useState<SessionExtrasResult | null>(null);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const [extrasError, setExtrasError] = useState<string | null>(null);

  const [telemetryData, setTelemetryData] = useState<TelemetryResult | null>(null);
  const [reliabilityData, setReliabilityData] = useState<ReliabilityResult | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const telemetryVersionRef = useRef('');

  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  const filterRef = useRef(filter);
  filterRef.current = filter;

  const hydrateOverview = useCallback((data: OverviewResult) => {
    setOverview(data);
    setOverviewLoading(false);
    setError(null);
  }, []);

  const handleInitialError = useCallback((message: string) => {
    if (message) setError(message);
    setOverviewLoading(false);
  }, []);

  const fetchOverview = useCallback(
    async (targetFilter: StatsFilter) => {
      const isLatest = startReq('overview');
      setOverviewLoading(true);
      try {
        const raw = await callTool(TOOL_NAMES.app_get_overview, { filter: targetFilter });
        if (!isLatest()) return;
        const data = parseToolOutput(TOOL_NAMES.app_get_overview, raw);
        markHydrated();
        setOverview(data);
        setError(null);
      } catch (err) {
        if (!isLatest()) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isLatest()) {
          setOverviewLoading(false);
        }
      }
    },
    [callTool, markHydrated, startReq],
  );

  const fetchCurrentOverview = useCallback(() => {
    void fetchOverview(filterRef.current);
  }, [fetchOverview]);

  const fetchProjects = useCallback(
    async (targetFilter: StatsFilter, versionKey: string) => {
      const isLatest = startReq('projects');
      setProjectsLoading(true);
      try {
        const raw = await callTool(TOOL_NAMES.app_get_projects, { filter: targetFilter });
        if (!isLatest()) return;
        const data = parseToolOutput(TOOL_NAMES.app_get_projects, raw);
        projectsVersionRef.current = versionKey;
        setProjectsData(data);
        setError(null);
      } catch (err) {
        if (!isLatest()) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isLatest()) {
          setProjectsLoading(false);
        }
      }
    },
    [callTool, startReq],
  );

  const openProjectDetail = useCallback(
    async (targetProjectId: string) => {
      setSelectedProjectId(targetProjectId);
      setProjectDetail(null);
      setProjectDetailError(null);
      setProjectDetailLoading(true);
      const isLatest = startReq('projectDetail');
      try {
        const raw = await callTool(TOOL_NAMES.app_get_project_detail, {
          projectId: targetProjectId,
          filter: filterRef.current,
        });
        if (!isLatest()) return;
        const data = parseToolOutput(TOOL_NAMES.app_get_project_detail, raw);
        setProjectDetail(data);
      } catch (err) {
        if (!isLatest()) return;
        setProjectDetailError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isLatest()) {
          setProjectDetailLoading(false);
        }
      }
    },
    [callTool, startReq],
  );

  const closeProjectDetail = useCallback(() => {
    cancelReq('projectDetail');
    setSelectedProjectId(null);
    setProjectDetail(null);
    setProjectDetailError(null);
    setProjectDetailLoading(false);
  }, [cancelReq]);

  const fetchSessions = useCallback(
    async (
      targetFilter: StatsFilter,
      targetSort: SessionSortField,
      targetDir: 'asc' | 'desc',
      targetOffset: number,
      versionKey: string,
    ) => {
      const isLatest = startReq('sessions');
      setSessionsLoading(true);
      try {
        const raw = await callTool(TOOL_NAMES.app_list_sessions, {
          filter: targetFilter,
          sort: targetSort,
          sortDir: targetDir,
          offset: targetOffset,
          limit: SESSIONS_PAGE_SIZE,
        });
        if (!isLatest()) return;
        const data = parseToolOutput(TOOL_NAMES.app_list_sessions, raw);
        sessionsVersionRef.current = versionKey;
        setSessionsData(data);
        setError(null);
      } catch (err) {
        if (!isLatest()) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isLatest()) {
          setSessionsLoading(false);
        }
      }
    },
    [callTool, startReq],
  );

  const fetchTelemetry = useCallback(
    async (targetFilter: StatsFilter, versionKey: string) => {
      const isLatest = startReq('telemetry');
      setTelemetryLoading(true);
      setTelemetryError(null);
      try {
        const [telRaw, relRaw] = await Promise.all([
          callTool(TOOL_NAMES.app_get_telemetry, { filter: targetFilter }),
          callTool(TOOL_NAMES.app_get_reliability, { filter: targetFilter }),
        ]);
        if (!isLatest()) return;
        const tel = parseToolOutput(TOOL_NAMES.app_get_telemetry, telRaw);
        const rel = parseToolOutput(TOOL_NAMES.app_get_reliability, relRaw);
        telemetryVersionRef.current = versionKey;
        setTelemetryData(tel);
        setReliabilityData(rel);
      } catch (err) {
        if (!isLatest()) return;
        setTelemetryError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isLatest()) {
          setTelemetryLoading(false);
        }
      }
    },
    [callTool, startReq],
  );

  const openSessionDetail = useCallback(
    async (conversationId: ConversationId) => {
      setSelectedSessionId(conversationId);
      setSessionDetail(null);
      setDetailError(null);
      setDetailLoading(true);
      setSessionExtras(null);
      setExtrasError(null);
      setExtrasLoading(true);
      const isLatest = startReq('detail');

      const detailPromise = callTool(TOOL_NAMES.app_get_session_detail, { conversationId })
        .then((raw) => {
          if (!isLatest()) return;
          setSessionDetail(parseToolOutput(TOOL_NAMES.app_get_session_detail, raw));
        })
        .catch((err) => {
          if (!isLatest()) return;
          setDetailError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (isLatest()) setDetailLoading(false);
        });

      const extrasPromise = callTool(TOOL_NAMES.app_get_session_extras, { conversationId })
        .then((raw) => {
          if (!isLatest()) return;
          setSessionExtras(parseToolOutput(TOOL_NAMES.app_get_session_extras, raw));
        })
        .catch((err) => {
          if (!isLatest()) return;
          setExtrasError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (isLatest()) setExtrasLoading(false);
        });

      await Promise.all([detailPromise, extrasPromise]);
    },
    [callTool, startReq],
  );

  const loadFullTurn = useCallback(
    async (conversationId: ConversationId, stepIndex: number): Promise<FullTurnResult> => {
      const raw = await callTool(TOOL_NAMES.app_get_turn_full, { conversationId, stepIndex });
      return parseToolOutput(TOOL_NAMES.app_get_turn_full, raw);
    },
    [callTool],
  );

  const closeDetail = useCallback(() => {
    cancelReq('detail');
    setSelectedSessionId(null);
    setSessionDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    setSessionExtras(null);
    setExtrasError(null);
    setExtrasLoading(false);
  }, [cancelReq]);

  const lastFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (!connected) return;
    if (lastFilterKeyRef.current === filterKey) return;
    lastFilterKeyRef.current = filterKey;
    projectsVersionRef.current = '';
    sessionsVersionRef.current = '';
    telemetryVersionRef.current = '';
    void fetchOverview(filter);
  }, [connected, filter, filterKey, fetchOverview]);

  useEffect(() => {
    if (!connected || tab !== 'projects') return;
    if (projectsVersionRef.current === filterKey) return;
    void fetchProjects(filter, filterKey);
  }, [connected, tab, filter, filterKey, fetchProjects]);

  const sessionsQueryKey = `${filterKey}|${sort}|${sortDir}|${offset}`;
  useEffect(() => {
    if (!connected || tab !== 'sessions') return;
    if (sessionsVersionRef.current === sessionsQueryKey) return;
    void fetchSessions(filter, sort, sortDir, offset, sessionsQueryKey);
  }, [connected, tab, filter, sort, sortDir, offset, sessionsQueryKey, fetchSessions]);

  useEffect(() => {
    if (!connected || tab !== 'telemetry') return;
    if (telemetryVersionRef.current === filterKey) return;
    void fetchTelemetry(filter, filterKey);
  }, [connected, tab, filter, filterKey, fetchTelemetry]);

  const refreshActiveViews = useCallback(async () => {
    projectsVersionRef.current = '';
    sessionsVersionRef.current = '';
    telemetryVersionRef.current = '';
    await fetchOverview(filter);
    if (tab === 'projects') {
      await fetchProjects(filter, filterKey);
    } else if (tab === 'sessions') {
      await fetchSessions(filter, sort, sortDir, offset, sessionsQueryKey);
    } else if (tab === 'telemetry') {
      await fetchTelemetry(filter, filterKey);
    }
  }, [
    fetchOverview,
    fetchProjects,
    fetchSessions,
    fetchTelemetry,
    filter,
    filterKey,
    tab,
    sort,
    sortDir,
    offset,
    sessionsQueryKey,
  ]);

  const handleRefreshPrices = async () => {
    setRefreshingPrices(true);
    setError(null);
    try {
      await callTool(TOOL_NAMES.app_refresh_prices, {});
      await refreshActiveViews();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingPrices(false);
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    setError(null);
    try {
      await callTool(TOOL_NAMES.app_reindex, {});
      await refreshActiveViews();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReindexing(false);
    }
  };

  const handleSaveOverride = async (input: PriceOverrideInput) => {
    await callTool(TOOL_NAMES.app_set_price_override, {
      canonicalId: input.canonicalId,
      inputPer1MUsd: input.inputPer1MUsd,
      cacheReadPer1MUsd: input.cacheReadPer1MUsd,
      outputPer1MUsd: input.outputPer1MUsd,
    });
    await refreshActiveViews();
  };

  const handleExportReport = async (
    format: ExportFormat,
    scope: ExportScope,
  ): Promise<string> => {
    const raw = await callTool(TOOL_NAMES.app_export_report, { format, scope, filter });
    const data = parseToolOutput(TOOL_NAMES.app_export_report, raw);
    const blob = new Blob([data.content], { type: data.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = data.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return data.filename;
  };

  return {
    error,
    setError,
    overview,
    overviewLoading,
    setOverviewLoading,
    hydrateOverview,
    handleInitialError,
    fetchCurrentOverview,
    projectsData,
    projectsLoading,
    selectedProjectId,
    projectDetail,
    projectDetailLoading,
    projectDetailError,
    openProjectDetail,
    closeProjectDetail,
    sessionsData,
    sessionsLoading,
    selectedSessionId,
    sessionDetail,
    detailLoading,
    detailError,
    sessionExtras,
    extrasLoading,
    extrasError,
    openSessionDetail,
    loadFullTurn,
    closeDetail,
    telemetryData,
    reliabilityData,
    telemetryLoading,
    telemetryError,
    refreshingPrices,
    reindexing,
    handleRefreshPrices,
    handleReindex,
    handleSaveOverride,
    handleExportReport,
    anyRefreshing: overviewLoading || projectsLoading || sessionsLoading || telemetryLoading,
  };
}
