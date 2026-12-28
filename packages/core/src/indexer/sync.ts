import type { Database } from 'bun:sqlite';
import { closeSync, openSync } from 'node:fs';
import { annotationsDir, crashesDir, daemonDir, projectsDir } from '../paths.ts';
import { loadAnnotations } from '../sources/annotations.ts';
import { loadDaemonVersions } from '../sources/daemon.ts';
import {
  createOutsideProjectRecord,
  loadProjectRegistry,
  resolveProjectForSession,
} from '../sources/projects.ts';
import {
  loadAgentMessagesForSession,
  loadSubagentsForSession,
  type SubagentMeta,
} from '../sources/subagents.ts';
import { loadSummaries } from '../sources/summaries.ts';
import { computeSessionTiming } from '../sources/transcripts.ts';
import {
  CHECKPOINT_MODEL_ID,
  OUTSIDE_PROJECT_ID,
  UNATTRIBUTED_MODEL_ID,
  asConversationId,
  asProjectId,
  type ProjectRecord,
  type SessionKind,
} from '../types.ts';
import {
  collectMediaTypesJson,
  computeLatenciesByOffset,
  discoverTranscriptsFromDir,
  readHeadHash,
  readTimingPrefix,
  readTranscriptSlice,
  resolveSurface,
  type DiscoveredTranscript,
} from './transcript-io.ts';

interface SyncStateRow {
  conversation_id: string;
  app_data_dir: string;
  transcript_path: string;
  mtime_ms: number;
  file_size: number;
  byte_offset: number;
  head_hash: string;
  truncated_count: number;
}

interface TurnAggregateRow {
  turn_count: number;
  planner_turns: number;
  first_event_at: string | null;
  last_event_at: string | null;
  input_tokens: number | null;
  cache_read_tokens: number | null;
  output_tokens: number | null;
  unattributed_tokens: number | null;
  checkpoint_tokens: number | null;
  thinking_chars: number | null;
  media_count: number | null;
}

interface ErrorAggregateRow {
  error_count: number;
  non_zero_exit_count: number;
}

interface PreservedSessionMetrics {
  active_ms: number;
  wall_ms: number;
  idle_gap_count: number;
  u2p_latencies_json: string;
  step_latencies_json: string;
}

interface ComputedMetrics {
  activeMs: number;
  wallMs: number;
  idleGapCount: number;
  u2pLatenciesJson: string;
  stepLatenciesJson: string;
  truncatedCount: number;
}

export interface SyncIndexOptions {
  db: Database;
  antigravityDir: string;
  antigravityCliDir: string;
  configDir: string;
  summariesFiles: string[];
  full?: boolean;
}

export interface SyncIndexResult {
  scanned: number;
  updated: number;
  removed: number;
  durationMs: number;
  indexedAt: string;
}

export function syncIndex(opts: SyncIndexOptions): SyncIndexResult {
  const { db, antigravityDir, antigravityCliDir, configDir, summariesFiles } = opts;
  const start = performance.now();
  const nowIso = new Date().toISOString();

  const discovered = new Map<string, DiscoveredTranscript>();
  discoverTranscriptsFromDir(antigravityCliDir, 'cli', discovered);
  discoverTranscriptsFromDir(antigravityDir, 'app', discovered);

  const projectRegistry = loadProjectRegistry(projectsDir(configDir));
  const annotations = loadAnnotations(annotationsDir(antigravityDir));
  const summaries = loadSummaries(summariesFiles);
  const daemonRecords = loadDaemonVersions(
    daemonDir(antigravityDir),
    crashesDir(antigravityDir),
  );

  const subagentMetaById = new Map<string, SubagentMeta & { parentId: string }>();
  for (const entry of discovered.values()) {
    const subs = loadSubagentsForSession(entry.sessionBrainDir);
    for (const sub of subs) {
      subagentMetaById.set(sub.conversationId, { ...sub, parentId: entry.conversationId });
    }
  }

  const prevStateStmt = db.prepare(
    'SELECT conversation_id, app_data_dir, transcript_path, mtime_ms, file_size, byte_offset, head_hash, truncated_count FROM sync_state',
  );
  const prevMetricsStmt = db.prepare(
    'SELECT active_ms, wall_ms, idle_gap_count, u2p_latencies_json, step_latencies_json FROM sessions WHERE conversation_id = ?',
  );
  const hasTurnsStmt = db.prepare(
    'SELECT 1 FROM turn_events WHERE conversation_id = ? LIMIT 1',
  );
  let prevRows: SyncStateRow[];
  try {
    prevRows = prevStateStmt.all() as SyncStateRow[];
  } finally {
    prevStateStmt.finalize();
  }
  const prevById = new Map(prevRows.map((row) => [row.conversation_id, row]));

  const deleteTurns = db.prepare('DELETE FROM turn_events WHERE conversation_id = ?');
  const deleteTools = db.prepare('DELETE FROM tool_calls WHERE conversation_id = ?');
  const deleteErrors = db.prepare('DELETE FROM error_events WHERE conversation_id = ?');
  const deleteMessages = db.prepare('DELETE FROM agent_messages WHERE conversation_id = ?');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE conversation_id = ?');
  const deleteState = db.prepare('DELETE FROM sync_state WHERE conversation_id = ?');

  const insertTurn = db.prepare(`
    INSERT OR REPLACE INTO turn_events (
      conversation_id, byte_offset, step_index, event_kind, created_at, day, model,
      input_tokens, cache_read_tokens, output_tokens, thinking_chars, media_count,
      media_types_json, latency_ms, tool_names_json, error_count, truncated_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateTurnLatency = db.prepare(
    'UPDATE turn_events SET latency_ms = ? WHERE conversation_id = ? AND byte_offset = ?',
  );
  const insertTool = db.prepare(`
    INSERT OR REPLACE INTO tool_calls (
      conversation_id, byte_offset, seq, step_index, tool_name, mcp_server, mcp_tool,
      command_exec, bypass_sandbox, is_daemon, file_ext, skill_name,
      subagent_type, subagent_model, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertError = db.prepare(`
    INSERT OR REPLACE INTO error_events (
      conversation_id, byte_offset, seq, step_index, event_type, category,
      exit_code, exit_code_source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMessage = db.prepare(`
    INSERT OR REPLACE INTO agent_messages (
      id, conversation_id, sender, recipient, priority, source_tool, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertState = db.prepare(`
    INSERT OR REPLACE INTO sync_state (
      conversation_id, app_data_dir, transcript_path, mtime_ms, file_size, byte_offset, head_hash, truncated_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const upsertProject = db.prepare(`
    INSERT OR REPLACE INTO projects (
      project_id, name, source, workspace_uris_json, environments_json,
      is_workspace_only, has_sidecar
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDaemon = db.prepare(`
    INSERT OR REPLACE INTO daemon_versions (
      id, version, pid, observed_at, source_kind
    ) VALUES (?, ?, ?, ?, ?)
  `);
  const aggTurns = db.prepare(`
    SELECT COUNT(*) AS turn_count,
           SUM(CASE WHEN event_kind = 'planner' THEN 1 ELSE 0 END) AS planner_turns,
           MIN(created_at) AS first_event_at,
           MAX(created_at) AS last_event_at,
           SUM(input_tokens) AS input_tokens,
           SUM(cache_read_tokens) AS cache_read_tokens,
           SUM(output_tokens) AS output_tokens,
           SUM(CASE WHEN model = '${UNATTRIBUTED_MODEL_ID}' THEN input_tokens + cache_read_tokens + output_tokens ELSE 0 END) AS unattributed_tokens,
           SUM(CASE WHEN model = '${CHECKPOINT_MODEL_ID}' THEN input_tokens + cache_read_tokens + output_tokens ELSE 0 END) AS checkpoint_tokens,
           SUM(thinking_chars) AS thinking_chars,
           SUM(media_count) AS media_count
    FROM turn_events
    WHERE conversation_id = ?
  `);
  const aggErrors = db.prepare(`
    SELECT SUM(CASE WHEN category != 'exit_code' THEN 1 ELSE 0 END) AS error_count,
           SUM(CASE WHEN category = 'exit_code' THEN 1 ELSE 0 END) AS non_zero_exit_count
    FROM error_events
    WHERE conversation_id = ?
  `);
  const mediaTypesStmt = db.prepare(
    'SELECT media_types_json FROM turn_events WHERE conversation_id = ?',
  );
  const upsertSession = db.prepare(`
    INSERT OR REPLACE INTO sessions (
      conversation_id, title, preview, surface, project_id, project_name,
      normalized_workspace, environment_name, session_kind, workspace_uris,
      parent_id, spawner_id, agent_name, role, nesting_depth, spawn_step_index,
      subagent_state, step_count, planner_turns, error_count, non_zero_exit_count,
      first_event_at, last_event_at, last_user_input_at, last_user_view_at,
      active_ms, wall_ms, idle_gap_count, u2p_latencies_json, step_latencies_json,
      input_tokens, cache_read_tokens, output_tokens, unattributed_tokens,
      checkpoint_tokens, thinking_chars, media_count, media_types_json,
      truncated_count, status, not_fully_idle, killed, pinned, archived,
      has_waiting_steps
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const setMetaStmt = db.prepare(
    'INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?, ?)',
  );

  const extraProjects = new Map<string, ProjectRecord>();
  const syncSessionRow = (
    entry: DiscoveredTranscript,
    metrics: ComputedMetrics,
  ): void => {
    const id = entry.conversationId;
    const agg = aggTurns.get(id) as TurnAggregateRow | null;
    if (!agg || agg.turn_count === 0 || agg.last_event_at === null) {
      deleteSession.run(id);
      return;
    }

    const errAgg = aggErrors.get(id) as ErrorAggregateRow | null;
    const meta = summaries.get(id);
    const ann = annotations.byConversation.get(id);
    const sideInfo = annotations.sideQuestionParent.get(id);
    const subMeta = subagentMetaById.get(id);

    const parentId = sideInfo
      ? sideInfo.parentId
      : (meta?.parentId ?? subMeta?.parentId ?? null);
    const parentMeta = parentId ? summaries.get(parentId) : undefined;
    const parentDiscovered = parentId ? discovered.get(parentId) : undefined;

    const metaTitle = meta?.title && meta.title !== id ? meta.title : null;
    const title = sideInfo
      ? sideInfo.title || metaTitle || parentMeta?.title || id
      : metaTitle || ann?.title || id;

    let surface = resolveSurface(meta, entry.origin);
    if (sideInfo && surface === 'unknown') {
      surface = resolveSurface(parentMeta, parentDiscovered?.origin ?? 'app');
    }

    const effectiveProjectId = sideInfo
      ? (meta?.projectId ?? parentMeta?.projectId ?? null)
      : (meta?.projectId ?? null);
    const effectiveWorkspaces =
      sideInfo && (!meta || meta.workspaceUris.length === 0)
        ? (parentMeta?.workspaceUris ?? [])
        : (meta?.workspaceUris ?? []);

    const resolvedProject = resolveProjectForSession({
      projectId: effectiveProjectId,
      workspaceUris: effectiveWorkspaces,
      registry: projectRegistry,
    });

    if (!projectRegistry.has(resolvedProject.projectId) && !extraProjects.has(resolvedProject.projectId)) {
      if (resolvedProject.projectId === OUTSIDE_PROJECT_ID) {
        extraProjects.set(resolvedProject.projectId, createOutsideProjectRecord());
      } else {
        extraProjects.set(resolvedProject.projectId, {
          id: asProjectId(resolvedProject.projectId),
          name: resolvedProject.projectName,
          source: resolvedProject.source,
          workspaceUris: resolvedProject.normalizedWorkspace
            ? [resolvedProject.normalizedWorkspace]
            : [],
          environments: [],
          isWorkspaceOnly: false,
          hasSidecar: false,
        });
      }
    }

    const spawnerId = meta?.spawnerId ?? null;
    const nestingDepth = meta?.nestingDepth ?? (parentId ? 1 : 0);
    const sessionKind: SessionKind = sideInfo
      ? 'side_question'
      : parentId !== null ||
          spawnerId !== null ||
          nestingDepth > 0 ||
          meta?.nonTopLevel === true ||
          subMeta !== undefined
        ? 'subagent'
        : 'root';

    const subagentState = subMeta?.state ?? (meta?.killed ? 'killed' : null);
    const mediaTypesJson = collectMediaTypesJson(mediaTypesStmt, id);

    upsertSession.run(
      id,
      title,
      meta?.preview ?? '',
      surface,
      resolvedProject.projectId,
      resolvedProject.projectName,
      resolvedProject.normalizedWorkspace,
      resolvedProject.environmentName,
      sessionKind,
      JSON.stringify(effectiveWorkspaces),
      parentId,
      spawnerId,
      meta?.agentName ?? subMeta?.typeName ?? null,
      subMeta?.role ?? null,
      nestingDepth,
      subMeta?.spawnStepIndex ?? null,
      subagentState,
      meta?.stepCount ?? agg.turn_count,
      agg.planner_turns ?? 0,
      errAgg?.error_count ?? 0,
      errAgg?.non_zero_exit_count ?? 0,
      agg.first_event_at,
      agg.last_event_at,
      meta?.lastUserInputAt ?? null,
      ann?.lastUserViewAt ?? null,
      metrics.activeMs,
      metrics.wallMs,
      metrics.idleGapCount,
      metrics.u2pLatenciesJson,
      metrics.stepLatenciesJson,
      agg.input_tokens ?? 0,
      agg.cache_read_tokens ?? 0,
      agg.output_tokens ?? 0,
      agg.unattributed_tokens ?? 0,
      agg.checkpoint_tokens ?? 0,
      agg.thinking_chars ?? 0,
      agg.media_count ?? 0,
      mediaTypesJson,
      metrics.truncatedCount,
      meta?.status ?? null,
      meta?.notFullyIdle ? 1 : 0,
      meta?.killed ? 1 : 0,
      meta?.pinned ? 1 : 0,
      0,
      meta?.hasWaitingSteps ? 1 : 0,
    );
  };

  let updated = 0;
  let removed = 0;

  try {
    const commit = db.transaction(() => {
      for (const prev of prevRows) {
        if (!discovered.has(prev.conversation_id)) {
          deleteTurns.run(prev.conversation_id);
          deleteTools.run(prev.conversation_id);
          deleteErrors.run(prev.conversation_id);
          deleteMessages.run(prev.conversation_id);
          deleteSession.run(prev.conversation_id);
          deleteState.run(prev.conversation_id);
          removed += 1;
        }
      }

      for (const entry of discovered.values()) {
        const prev = prevById.get(entry.conversationId);
        const unchanged =
          !opts.full &&
          prev &&
          prev.transcript_path === entry.transcriptPath &&
          prev.mtime_ms === entry.mtimeMs &&
          prev.file_size === entry.fileSize;

        if (unchanged) {
          const existing = prevMetricsStmt.get(
            entry.conversationId,
          ) as PreservedSessionMetrics | null;
          if (existing) {
            syncSessionRow(entry, {
              activeMs: existing.active_ms,
              wallMs: existing.wall_ms,
              idleGapCount: existing.idle_gap_count,
              u2pLatenciesJson: existing.u2p_latencies_json,
              stepLatenciesJson: existing.step_latencies_json,
              truncatedCount: prev.truncated_count,
            });
          } else if (hasTurnsStmt.get(entry.conversationId)) {
            const timing = computeSessionTiming(
              readTimingPrefix(entry.transcriptPath, prev.byte_offset),
            );
            syncSessionRow(entry, {
              activeMs: timing.activeMs,
              wallMs: timing.wallMs,
              idleGapCount: timing.idleGapCount,
              u2pLatenciesJson: JSON.stringify(timing.userToPlannerLatenciesMs),
              stepLatenciesJson: JSON.stringify(timing.stepLatenciesMs),
              truncatedCount: prev.truncated_count,
            });
            updated += 1;
          }
          continue;
        }

        let startOffset = 0;
        let needsReset = true;
        if (
          !opts.full &&
          prev &&
          prev.transcript_path === entry.transcriptPath &&
          entry.fileSize >= prev.file_size &&
          prev.byte_offset <= entry.fileSize
        ) {
          const fd = openSync(entry.transcriptPath, 'r');
          let currentHeadHash: string;
          try {
            currentHeadHash = readHeadHash(fd, prev.file_size);
          } finally {
            closeSync(fd);
          }
          if (currentHeadHash === prev.head_hash) {
            startOffset = prev.byte_offset;
            needsReset = false;
          }
        }

        let prevTruncated = 0;
        if (needsReset) {
          deleteTurns.run(entry.conversationId);
          deleteTools.run(entry.conversationId);
          deleteErrors.run(entry.conversationId);
        } else {
          prevTruncated = prev?.truncated_count ?? 0;
        }

        const sliced = readTranscriptSlice(
          entry.transcriptPath,
          entry.conversationId,
          startOffset,
          entry.fileSize,
        );

        const prefixEvents =
          !needsReset && startOffset > 0
            ? readTimingPrefix(entry.transcriptPath, startOffset)
            : [];
        const allTimingEvents =
          prefixEvents.length > 0
            ? [...prefixEvents, ...sliced.timingEvents]
            : sliced.timingEvents;
        const timing = computeSessionTiming(allTimingEvents);
        const latencies = computeLatenciesByOffset(allTimingEvents);

        if (prefixEvents.length > 0 && sliced.timingEvents.length > 0) {
          let prefixMaxTs = -Infinity;
          for (const ev of prefixEvents) {
            const ts = Date.parse(ev.createdAt);
            if (Number.isFinite(ts) && ts > prefixMaxTs) prefixMaxTs = ts;
          }
          let sliceMinTs = Infinity;
          for (const ev of sliced.timingEvents) {
            const ts = Date.parse(ev.createdAt);
            if (Number.isFinite(ts) && ts < sliceMinTs) sliceMinTs = ts;
          }
          if (sliceMinTs < prefixMaxTs) {
            for (const ev of prefixEvents) {
              updateTurnLatency.run(
                latencies.get(ev.byteOffset) ?? null,
                entry.conversationId,
                ev.byteOffset,
              );
            }
          }
        }

        for (const row of sliced.turns) {
          insertTurn.run(
            row.event.conversationId,
            row.byteOffset,
            row.event.stepIndex,
            row.event.eventKind,
            row.event.createdAt,
            row.event.day,
            row.event.model,
            row.event.tokens.input,
            row.event.tokens.cacheRead,
            row.event.tokens.output,
            row.event.thinkingChars,
            row.event.mediaCount,
            JSON.stringify(row.event.mediaTypes),
            latencies.get(row.byteOffset) ?? null,
            JSON.stringify(row.event.toolNames),
            row.event.errorCount,
            row.event.truncatedCount,
          );
        }

        let lastToolOffset = -1;
        let toolSeq = 0;
        for (const row of sliced.toolCalls) {
          if (row.byteOffset === lastToolOffset) {
            toolSeq += 1;
          } else {
            lastToolOffset = row.byteOffset;
            toolSeq = 0;
          }
          insertTool.run(
            row.call.conversationId,
            row.byteOffset,
            toolSeq,
            row.call.stepIndex,
            row.call.toolName,
            row.call.mcpServer,
            row.call.mcpTool,
            row.call.commandExec,
            row.call.bypassSandbox ? 1 : 0,
            row.call.isDaemon ? 1 : 0,
            row.call.fileExt,
            row.call.skillName,
            row.call.subagentType,
            row.call.subagentModel,
            row.call.createdAt,
          );
        }

        let lastErrorOffset = -1;
        let errorSeq = 0;
        for (const row of sliced.errors) {
          if (row.byteOffset === lastErrorOffset) {
            errorSeq += 1;
          } else {
            lastErrorOffset = row.byteOffset;
            errorSeq = 0;
          }
          insertError.run(
            row.error.conversationId,
            row.byteOffset,
            errorSeq,
            row.error.stepIndex,
            row.error.eventType,
            row.error.category,
            row.error.exitCode,
            row.error.exitCodeSource,
            row.error.createdAt,
          );
        }

        deleteMessages.run(entry.conversationId);
        const messages = loadAgentMessagesForSession(
          entry.sessionBrainDir,
          asConversationId(entry.conversationId),
        );
        for (const msg of messages) {
          insertMessage.run(
            msg.id,
            msg.conversationId,
            msg.sender,
            msg.recipient,
            msg.priority,
            msg.sourceTool,
            msg.createdAt,
          );
        }

        const nextTruncated = prevTruncated + sliced.truncatedDelta;
        upsertState.run(
          entry.conversationId,
          entry.appDataDir,
          entry.transcriptPath,
          entry.mtimeMs,
          entry.fileSize,
          sliced.nextOffset,
          sliced.headHash,
          nextTruncated,
        );

        syncSessionRow(entry, {
          activeMs: timing.activeMs,
          wallMs: timing.wallMs,
          idleGapCount: timing.idleGapCount,
          u2pLatenciesJson: JSON.stringify(timing.userToPlannerLatenciesMs),
          stepLatenciesJson: JSON.stringify(timing.stepLatenciesMs),
          truncatedCount: nextTruncated,
        });
        updated += 1;
      }

      db.run('DELETE FROM projects');
      for (const project of projectRegistry.values()) {
        upsertProject.run(
          project.id,
          project.name,
          project.source,
          JSON.stringify(project.workspaceUris),
          JSON.stringify(project.environments),
          project.isWorkspaceOnly ? 1 : 0,
          project.hasSidecar ? 1 : 0,
        );
      }
      for (const project of extraProjects.values()) {
        upsertProject.run(
          project.id,
          project.name,
          project.source,
          JSON.stringify(project.workspaceUris),
          JSON.stringify(project.environments),
          project.isWorkspaceOnly ? 1 : 0,
          project.hasSidecar ? 1 : 0,
        );
      }

      db.run('DELETE FROM daemon_versions');
      for (const rec of daemonRecords) {
        insertDaemon.run(rec.id, rec.version, rec.pid, rec.observedAt, rec.sourceKind);
      }

      setMetaStmt.run('last_indexed_at', nowIso);
    });
    commit();
  } finally {
    prevMetricsStmt.finalize();
    hasTurnsStmt.finalize();
    deleteTurns.finalize();
    deleteTools.finalize();
    deleteErrors.finalize();
    deleteMessages.finalize();
    deleteSession.finalize();
    deleteState.finalize();
    insertTurn.finalize();
    updateTurnLatency.finalize();
    insertTool.finalize();
    insertError.finalize();
    insertMessage.finalize();
    upsertState.finalize();
    upsertProject.finalize();
    insertDaemon.finalize();
    aggTurns.finalize();
    aggErrors.finalize();
    mediaTypesStmt.finalize();
    upsertSession.finalize();
    setMetaStmt.finalize();
  }

  return {
    scanned: discovered.size,
    updated,
    removed,
    durationMs: Math.round(performance.now() - start),
    indexedAt: nowIso,
  };
}
