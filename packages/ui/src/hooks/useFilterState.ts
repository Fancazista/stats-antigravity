import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SessionSurface } from '@stats-antigravity/core/types';
import type { DatePreset } from '../format';
import {
  type FilterValues,
  buildFilter,
  hasActiveFilterValues,
} from '../mcp/client';

const SEARCH_DEBOUNCE_MS = 250;

export type FilterToggleKey =
  | 'includeSubagents'
  | 'includeSideQuestions'
  | 'hasErrors'
  | 'onlyUnread';

type FilterCriteria = Omit<FilterValues, 'search'>;

const DEFAULT_CRITERIA: FilterCriteria = {
  datePreset: 'all',
  surface: 'all',
  model: '',
  projectId: '',
  includeSubagents: true,
  includeSideQuestions: true,
  hasErrors: false,
  onlyUnread: false,
};

export function useFilterState(onResetPage: () => void) {
  const [criteria, setCriteria] = useState<FilterCriteria>(DEFAULT_CRITERIA);
  const [searchInput, setSearchInputState] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const onResetPageRef = useRef(onResetPage);
  onResetPageRef.current = onResetPage;

  const prevSearchRef = useRef(searchInput);
  useEffect(() => {
    if (prevSearchRef.current === searchInput) return;
    prevSearchRef.current = searchInput;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      onResetPageRef.current();
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const values: FilterValues = useMemo(
    () => ({
      ...criteria,
      search: debouncedSearch,
    }),
    [criteria, debouncedSearch],
  );

  const filter = useMemo(() => buildFilter(values), [values]);
  const filterKey = useMemo(() => JSON.stringify(filter), [filter]);
  const hasActiveFilters = hasActiveFilterValues(values);
  const advancedCount =
    (criteria.includeSubagents ? 0 : 1) +
    (criteria.includeSideQuestions ? 0 : 1) +
    (criteria.hasErrors ? 1 : 0) +
    (criteria.onlyUnread ? 1 : 0);

  const setDatePreset = useCallback((datePreset: DatePreset) => {
    setCriteria((prev) => ({ ...prev, datePreset }));
    onResetPageRef.current();
  }, []);

  const setSurface = useCallback((surface: SessionSurface | 'all') => {
    setCriteria((prev) => ({ ...prev, surface }));
    onResetPageRef.current();
  }, []);

  const setModel = useCallback((model: string) => {
    setCriteria((prev) => ({ ...prev, model }));
    onResetPageRef.current();
  }, []);

  const toggleModel = useCallback((model: string) => {
    setCriteria((prev) => ({ ...prev, model: prev.model === model ? '' : model }));
    onResetPageRef.current();
  }, []);

  const setProjectId = useCallback((projectId: string) => {
    setCriteria((prev) => ({ ...prev, projectId }));
    onResetPageRef.current();
  }, []);

  const setSearchInput = useCallback((next: string) => {
    setSearchInputState(next);
  }, []);

  const clearSearch = useCallback(() => {
    prevSearchRef.current = '';
    setSearchInputState('');
    setDebouncedSearch('');
    onResetPageRef.current();
  }, []);

  const setToggle = useCallback((key: FilterToggleKey, checked: boolean) => {
    setCriteria((prev) => ({ ...prev, [key]: checked }));
    onResetPageRef.current();
  }, []);

  const clearAll = useCallback(() => {
    setCriteria(DEFAULT_CRITERIA);
    prevSearchRef.current = '';
    setSearchInputState('');
    setDebouncedSearch('');
    onResetPageRef.current();
  }, []);

  return {
    values,
    searchInput,
    debouncedSearch,
    filter,
    filterKey,
    hasActiveFilters,
    advancedCount,
    setDatePreset,
    setSurface,
    setModel,
    toggleModel,
    setProjectId,
    setSearchInput,
    clearSearch,
    setToggle,
    clearAll,
  };
}
