import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import type { OverviewResult } from '@stats-antigravity/core/types';
import {
  APP_VERSION,
  TOOL_NAMES,
  toolOutputSchemas,
} from '@stats-antigravity/mcp-server/contract';
import {
  callServerTool,
  extractStructured,
  extractToolError,
} from '../mcp/client';

export interface StatsClientHandlers {
  onToolInput: () => void;
  onToolResult: (data: OverviewResult) => void;
  onToolError: (message: string) => void;
  onFallbackFetch: () => void;
}

export function useStatsClient(handlersRef: RefObject<StatsClientHandlers>) {
  const appRef = useRef<McpApp | null>(null);
  const hydratedRef = useRef(false);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [connected, setConnected] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const callTool = useCallback(
    (name: string, args: Record<string, unknown>): Promise<unknown> =>
      callServerTool(appRef.current, name, args),
    [],
  );

  const markHydrated = useCallback(() => {
    hydratedRef.current = true;
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const app = new McpApp({ name: 'Stats', version: APP_VERSION }, {});
    appRef.current = app;

    app.ontoolinput = () => {
      if (!hydratedRef.current) {
        handlersRef.current.onToolInput();
      }
    };

    app.ontoolresult = (result) => {
      if (cancelled) return;
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (result.isError) {
        handlersRef.current.onToolError(extractToolError(result));
        return;
      }
      const parsed = toolOutputSchemas[TOOL_NAMES.open_stats].safeParse(
        extractStructured(result),
      );
      if (parsed.success) {
        hydratedRef.current = true;
        handlersRef.current.onToolResult(parsed.data);
      } else {
        handlersRef.current.onFallbackFetch();
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    const connect = async () => {
      try {
        await app.connect();
        if (cancelled) return;
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        setConnected(true);
        setConnectError(null);

        if (!hydratedRef.current) {
          fallbackTimerRef.current = setTimeout(() => {
            fallbackTimerRef.current = null;
            if (!cancelled && !hydratedRef.current) {
              handlersRef.current.onFallbackFetch();
            }
          }, 150);
        }
      } catch (err) {
        if (cancelled) return;
        setConnectError(err instanceof Error ? err.message : String(err));
        handlersRef.current.onToolError('');
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      void app.close?.();
      appRef.current = null;
    };
  }, [handlersRef]);

  return { connected, connectError, callTool, markHydrated };
}
