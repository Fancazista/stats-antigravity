import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CHECKPOINT_MODEL_ID,
  DEFAULT_CLI_PROJECT_ID,
  StatsStore,
  UNATTRIBUTED_MODEL_ID,
  asModelId,
  asUsdMicros,
  type ExportScope,
} from '../index.ts';

const tempDirs: string[] = [];

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'stats-ag-indexer-'));
  tempDirs.push(root);
  const antigravityDir = join(root, 'antigravity');
  const antigravityCliDir = join(root, 'antigravity-cli');
  const configDir = join(root, 'config');
  const dataDir = join(root, 'data');
  mkdirSync(join(antigravityDir, 'brain'), { recursive: true });
  mkdirSync(join(antigravityCliDir, 'brain'), { recursive: true });
  mkdirSync(join(configDir, 'projects'), { recursive: true });
  return { root, antigravityDir, antigravityCliDir, configDir, dataDir };
}

function writeTranscript(
  baseDir: string,
  conversationId: string,
  rows: unknown[],
  filename = 'transcript.jsonl',
): string {
  const logDir = join(baseDir, 'brain', conversationId, '.system_generated', 'logs');
  mkdirSync(logDir, { recursive: true });
  const filePath = join(logDir, filename);
  writeFileSync(filePath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return filePath;
}

function createSummariesDb(
  baseDir: string,
  summaries: Array<{
    id: string;
    title: string;
    preview?: string;
    source?: string;
    project_id?: string;
    workspace_uris?: string;
    parent_conversation_id?: string;
    spawner_conversation_id?: string;
    agent_name?: string;
    nesting_depth?: number;
    step_count?: number;
    not_fully_idle?: number;
    killed?: number;
    pinned?: number;
    has_waiting_steps?: number;
    status?: string;
    last_user_input_time?: string;
  }>,
  opts?: {
    parents?: Array<{ id: string; parent_id: string }>;
    ftsRows?: Array<{
      id: string;
      title: string;
      workspace?: string;
      project?: string;
      user_body?: string;
      agent_body?: string;
    }>;
  },
) {
  const db = new Database(join(baseDir, 'conversation_summaries.db'));
  db.run(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      preview TEXT NOT NULL DEFAULT '',
      step_count INTEGER NOT NULL DEFAULT 0,
      workspace_uris TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT '',
      project_id TEXT NOT NULL DEFAULT '',
      agent_name TEXT NOT NULL DEFAULT '',
      parent_conversation_id TEXT NOT NULL DEFAULT '',
      spawner_conversation_id TEXT NOT NULL DEFAULT '',
      nesting_depth INTEGER NOT NULL DEFAULT 0,
      non_top_level INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '',
      not_fully_idle INTEGER NOT NULL DEFAULT 0,
      killed INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      has_waiting_steps INTEGER NOT NULL DEFAULT 0,
      last_user_input_time TEXT NOT NULL DEFAULT ''
    )
  `);
  const insertSummary = db.query(`
    INSERT INTO conversation_summaries (
      conversation_id, title, preview, step_count, workspace_uris, source,
      project_id, agent_name, parent_conversation_id, spawner_conversation_id,
      nesting_depth, status, not_fully_idle, killed, pinned, has_waiting_steps,
      last_user_input_time
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of summaries) {
    insertSummary.run(
      s.id,
      s.title,
      s.preview ?? '',
      s.step_count ?? 0,
      s.workspace_uris ?? '[]',
      s.source ?? '',
      s.project_id ?? '',
      s.agent_name ?? '',
      s.parent_conversation_id ?? '',
      s.spawner_conversation_id ?? '',
      s.nesting_depth ?? 0,
      s.status ?? '',
      s.not_fully_idle ?? 0,
      s.killed ?? 0,
      s.pinned ?? 0,
      s.has_waiting_steps ?? 0,
      s.last_user_input_time ?? '',
    );
  }
  if (opts?.parents && opts.parents.length > 0) {
    db.run(
      'CREATE TABLE conversation_parents (conversation_id TEXT PRIMARY KEY, parent_id TEXT NOT NULL) WITHOUT ROWID',
    );
    const insertParent = db.query(
      'INSERT INTO conversation_parents (conversation_id, parent_id) VALUES (?, ?)',
    );
    for (const p of opts.parents) {
      insertParent.run(p.id, p.parent_id);
    }
  }
  if (opts?.ftsRows) {
    db.run(`
      CREATE VIRTUAL TABLE conversations_fts USING fts5(
        conversation_id UNINDEXED,
        chunk_index UNINDEXED,
        title,
        workspace,
        project,
        user_body,
        agent_body
      )
    `);
    const insertFts = db.query(
      'INSERT INTO conversations_fts (conversation_id, chunk_index, title, workspace, project, user_body, agent_body) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const [idx, r] of opts.ftsRows.entries()) {
      insertFts.run(
        r.id,
        idx,
        r.title,
        r.workspace ?? '',
        r.project ?? '',
        r.user_body ?? '',
        r.agent_body ?? '',
      );
    }
  }
  db.close();
}

function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v & 0x7f);
  return out;
}

function encodeChapter(startStep: number, endStep: number, title: string): number[] {
  const titleBytes = Array.from(new TextEncoder().encode(title));
  const entry = [
    ...encodeVarint(1 * 8 + 0),
    ...encodeVarint(startStep),
    ...encodeVarint(2 * 8 + 0),
    ...encodeVarint(endStep),
    ...encodeVarint(3 * 8 + 2),
    ...encodeVarint(titleBytes.length),
    ...titleBytes,
  ];
  return [...encodeVarint(1 * 8 + 2), ...encodeVarint(entry.length), ...entry];
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('StatsStore v2', () => {
  test('migrates v1 schema to v2 while preserving pricing_cache and pricing_meta', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    mkdirSync(dataDir, { recursive: true });
    const db = new Database(join(dataDir, 'index.db'));
    db.run(`
      CREATE TABLE sync_state (
        conversation_id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        mtime_ms INTEGER NOT NULL,
        file_size INTEGER NOT NULL,
        byte_offset INTEGER NOT NULL,
        head_hash TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE sessions (
        conversation_id TEXT PRIMARY KEY,
        title TEXT NOT NULL
      );
      CREATE TABLE turn_events (
        conversation_id TEXT NOT NULL,
        byte_offset INTEGER NOT NULL
      );
      CREATE TABLE pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE pricing_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    db.query(
      'INSERT INTO pricing_cache VALUES (?, ?, ?, ?, ?, ?)',
    ).run('cached-model', 2_000_000, 200_000, 8_000_000, 'openrouter', '2026-12-20T00:00:00Z');
    db.query('INSERT INTO pricing_meta VALUES (?, ?)').run('last_source', 'openrouter');
    db.query('INSERT INTO pricing_meta VALUES (?, ?)').run(
      'last_success_at',
      new Date().toISOString(),
    );
    db.query('INSERT INTO sessions VALUES (?, ?)').run('stale-v1', 'Old Title');
    db.close();

    writeTranscript(antigravityDir, 'sess-new', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-20T10:00:00Z',
        model: 'cached-model',
        input_tokens: 1_000_000,
        cache_read_tokens: 500_000,
        output_tokens: 250_000,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    const syncRes = store.sync();
    expect(syncRes.scanned).toBe(1);
    expect(syncRes.updated).toBe(1);

    const ov = store.getOverview();
    expect(ov.totalSessions).toBe(1);
    expect(ov.cost.pricedUsdMicros).toBe(asUsdMicros(2_000_000 + 100_000 + 2_000_000));
    expect(ov.cost.cacheUsdSavedMicros).toBe(asUsdMicros(900_000));
    expect(ov.pricingStatus.catalogSize).toBe(1);
    expect(ov.pricingStatus.lastSource).toBe('openrouter');
    expect(ov.pricingStatus.isStale).toBe(false);
    expect(store.getSessionDetail('stale-v1')).toBeNull();
    store.close();
  });

  test('ingests all 8 sources, resolves projects, stitches side questions, tracks sentinels, errors, telemetry, reliability, extras, and exports', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();

    writeFileSync(
      join(configDir, 'projects', 'proj-alpha.json'),
      JSON.stringify({
        id: 'proj-alpha',
        name: 'Alpha Workspace',
        projectResources: {
          resources: [{ folderUri: 'file:///C%3A/repo/alpha/' }],
        },
        environments: {
          environments: [
            {
              name: 'wt-feature',
              resources: { resources: [{ folderUri: 'file:///C:/repo/alpha-wt' }] },
            },
          ],
        },
        isWorkspaceOnly: false,
        sidecar: { port: 4000 },
      }),
    );

    mkdirSync(join(antigravityDir, 'annotations'), { recursive: true });
    writeFileSync(
      join(antigravityDir, 'annotations', 'sess-root.pbtxt'),
      'last_user_view_time: "2026-12-20T10:00:30.000Z" side_question_cascade_ids: "sess-sq" side_question_titles: { key: "sess-sq" value: "Side Q about cache" }',
    );

    mkdirSync(join(antigravityDir, 'daemon'), { recursive: true });
    mkdirSync(join(antigravityDir, 'crashes'), { recursive: true });
    writeFileSync(
      join(antigravityDir, 'daemon', 'hub_1234.json'),
      JSON.stringify({ lsVersion: '2.43.1', pid: 4242, csrfToken: 'SECRET_CSRF_TOKEN' }),
    );
    writeFileSync(join(antigravityDir, 'crashes', 'crash_9999_ab.log'), 'boom stack');

    createSummariesDb(
      antigravityDir,
      [
        {
          id: 'sess-root',
          title: 'Build analytics plugin',
          preview: 'secret preview phrase',
          source: '',
          project_id: 'proj-alpha',
          workspace_uris: JSON.stringify(['file:///C:/repo/alpha-wt']),
          step_count: 10,
          not_fully_idle: 1,
          pinned: 1,
          has_waiting_steps: 1,
          status: 'RUNNING',
          last_user_input_time: '2026-12-20T10:00:00Z',
        },
        {
          id: 'sess-sub',
          title: 'Core worker',
          preview: 'subagent task',
          source: '',
          project_id: 'proj-alpha',
          nesting_depth: 1,
          step_count: 5,
        },
      ],
      {
        parents: [{ id: 'sess-sub', parent_id: 'sess-root' }],
        ftsRows: [
          {
            id: 'sess-root',
            title: 'Build analytics plugin',
            user_body: 'hyperunique fts keyword',
          },
          { id: 'sess-sub', title: 'Core worker' },
        ],
      },
    );

    const rootBrain = join(antigravityDir, 'brain', 'sess-root');
    mkdirSync(join(rootBrain, '.system_generated', 'subagents'), { recursive: true });
    mkdirSync(join(rootBrain, '.system_generated', 'messages'), { recursive: true });
    mkdirSync(join(rootBrain, '.system_generated', 'tasks'), { recursive: true });
    mkdirSync(join(rootBrain, '.system_generated', 'steps', '1'), { recursive: true });
    mkdirSync(join(rootBrain, '.user_uploaded'), { recursive: true });
    mkdirSync(join(antigravityDir, 'chapter_titles'), { recursive: true });

    writeFileSync(
      join(rootBrain, '.system_generated', 'subagents', 'sess-sub.json'),
      JSON.stringify({
        conversationId: 'sess-sub',
        spawnStepIndex: 2,
        state: 'SUBAGENT_STATE_ALIVE',
        subagentDescriptor: { typeName: 'poteto-agent', role: 'Indexer Builder' },
      }),
    );
    writeFileSync(
      join(rootBrain, '.system_generated', 'messages', 'm1.json'),
      JSON.stringify({
        id: 'm1',
        sender: 'sess-root',
        recipient: 'sess-sub',
        priority: 'MESSAGE_PRIORITY_HIGH',
        timestamp: '2026-12-20T10:00:05Z',
        content: 'SECRET MESSAGE BODY',
        sourceMetadata: { tool: { toolCall: { name: 'invoke_subagent' } } },
      }),
    );
    writeFileSync(join(rootBrain, 'report.md'), '# Report');
    writeFileSync(
      join(rootBrain, 'report.md.metadata.json'),
      JSON.stringify({ summary: 'Stats summary', userFacing: true }),
    );
    writeFileSync(join(rootBrain, '.system_generated', 'tasks', 'task-1.log'), 'ok');
    writeFileSync(join(rootBrain, '.user_uploaded', 'shot.png'), 'png');
    writeFileSync(
      join(antigravityDir, 'chapter_titles', 'sess-root.pb'),
      new Uint8Array(encodeChapter(0, 5, 'Initial build')),
    );

    writeTranscript(antigravityDir, 'sess-root', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-20T10:00:00.000Z',
        content: 'secret prompt',
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-20T10:00:04.000Z',
        model: 'gemini-helium-tiered-xhigh',
        input_tokens: 100_000,
        cache_read_tokens: 300_000,
        output_tokens: 10_000,
        thinking: 'deep thought text',
        media: [{ mime_type: 'image/png' }],
        truncated_fields: ['content'],
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: { ServerName: '"github"', ToolName: '"list_issues"' },
          },
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify('git status --secret=nope'),
              BypassSandbox: 'true',
              IsDaemon: 'false',
            },
          },
          {
            name: 'read_file',
            args: {
              Path: JSON.stringify('/home/user/skills/caveman/SKILL.md'),
            },
          },
          {
            name: 'update_steps',
            args: {},
          },
          {
            name: 'invoke_subagent',
            args: { TypeName: '"poteto-agent"', Model: '"pro"' },
          },
        ],
      },
      {
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-20T10:00:10.000Z',
        exit_code: 2,
        content: 'Command exited with code 99',
      },
      {
        type: 'GENERIC',
        step_index: 3,
        created_at: '2026-12-20T10:00:15.000Z',
        content: 'Command exited with code 1',
      },
      {
        type: 'GENERIC',
        step_index: 4,
        created_at: '2026-12-20T10:00:20.000Z',
        status: 'ERROR',
        error: 'ENOENT: file not found',
        truncated_fields: ['output'],
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 5,
        created_at: '2026-12-20T10:45:20.000Z',
        input_tokens: 1_000,
        cache_read_tokens: 200,
        output_tokens: 300,
      },
      {
        type: 'CHECKPOINT',
        step_index: 6,
        created_at: '2026-12-20T10:45:25.000Z',
        input_tokens: 500,
        cache_read_tokens: 0,
        output_tokens: 50,
      },
    ]);
    writeTranscript(
      antigravityDir,
      'sess-root',
      [
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-20T10:00:04.000Z',
          full_payload: 'complete un-truncated turn',
        },
      ],
      'transcript_full.jsonl',
    );

    writeTranscript(antigravityDir, 'sess-sub', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-21T11:00:00.000Z',
        model: 'mystery-model',
        input_tokens: 50_000,
        cache_read_tokens: 0,
        output_tokens: 5_000,
        tool_calls: [
          {
            name: 'edit_file',
            args: { Path: JSON.stringify('/repo/src/index.ts') },
          },
        ],
        error: 'planner boom',
      },
    ]);

    writeTranscript(antigravityDir, 'sess-sq', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-21T12:00:00.000Z',
        model: 'gemini-4-neon',
        input_tokens: 10_000,
        cache_read_tokens: 0,
        output_tokens: 1_000,
      },
    ]);

    createSummariesDb(antigravityCliDir, [
      {
        id: 'sess-cli-reg',
        title: 'CLI matched session',
        source: 'CORTEX_TRAJECTORY_SOURCE_CLI',
        project_id: DEFAULT_CLI_PROJECT_ID,
        workspace_uris: JSON.stringify(['file:///c:/repo/alpha']),
      },
      {
        id: 'sess-cli-unmatched',
        title: 'CLI scratch session',
        source: 'CORTEX_TRAJECTORY_SOURCE_CLI',
        project_id: DEFAULT_CLI_PROJECT_ID,
        workspace_uris: JSON.stringify(['file:///c:/scratch/my-tool']),
      },
    ]);
    writeTranscript(antigravityCliDir, 'sess-cli-reg', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T09:00:00.000Z',
        model: 'gemini-4-hydrogen',
        input_tokens: 20_000,
        cache_read_tokens: 0,
        output_tokens: 2_000,
      },
    ]);
    writeTranscript(antigravityCliDir, 'sess-cli-unmatched', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T10:00:00.000Z',
        model: 'gemini-4-hydrogen',
        input_tokens: 5_000,
        cache_read_tokens: 0,
        output_tokens: 500,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    const syncRes = store.sync();
    expect(syncRes.scanned).toBe(5);
    expect(syncRes.updated).toBe(5);

    const ov = store.getOverview();
    expect(ov.totalSessions).toBe(5);
    expect(ov.totalTurns).toBe(7);
    expect(ov.totalErrors).toBe(2);
    expect(ov.nonZeroExitCount).toBe(2);
    expect(ov.unattributedTokens).toBe(1_500);
    expect(ov.checkpointTokens).toBe(550);
    expect(ov.cost.unattributedTokens).toBe(1_500);
    expect(ov.cost.checkpointTokens).toBe(550);
    expect(ov.cost.unpricedModels).toEqual([asModelId('mystery-model')]);
    expect(ov.cost.unpricedTokens).toEqual({ input: 50_000, cacheRead: 0, output: 5_000 });
    expect(ov.cost.cacheUsdSavedMicros).toBe(asUsdMicros(427_500));
    expect(ov.thinkingChars).toBe('deep thought text'.length);
    expect(ov.mediaCount).toBe(1);
    expect(ov.activeDayStreak).toBe(3);
    expect(ov.heatmap.length).toBeGreaterThan(0);
    expect(ov.schemaBoundaries).toEqual([
      { date: '2026-11-18', label: 'Model IDs recorded' },
      { date: '2026-12-15', label: 'Structured exit codes recorded' },
    ]);
    expect(ov.availableProjects).toEqual([
      { id: 'proj-alpha', name: 'Alpha Workspace' },
      { id: 'cli-ws:my-tool', name: 'my-tool' },
    ]);

    const projects = store.getProjects();
    expect(projects.totalProjects).toBe(2);
    const alphaProj = projects.projects.find((p) => p.id === 'proj-alpha')!;
    expect(alphaProj.name).toBe('Alpha Workspace');
    expect(alphaProj.sessions).toBe(4);
    expect(alphaProj.rootSessions).toBe(2);
    expect(alphaProj.subagentSessions).toBe(1);
    expect(alphaProj.environments).toEqual(['wt-feature']);
    expect(alphaProj.errorCount).toBe(2);
    expect(alphaProj.nonZeroExitCount).toBe(2);

    const alphaDetail = store.getProjectDetail('proj-alpha');
    expect(alphaDetail).not.toBeNull();
    expect(alphaDetail?.environments.map((e) => e.name).sort()).toEqual(['default', 'wt-feature']);
    expect(alphaDetail?.topSessions.length).toBe(4);
    expect(store.getProjectDetail('non-existent')).toBeNull();

    const ftsRes = store.listSessions({ filter: { search: 'hyperunique' } });
    expect(ftsRes.searchMode).toBe('fts');
    expect(ftsRes.total).toBe(1);
    expect(ftsRes.sessions[0]?.id).toBe('sess-root' as never);

    const ftsMiss = store.listSessions({ filter: { search: 'zzz_not_in_fts_zzz' } });
    expect(ftsMiss.searchMode).toBe('fts');
    expect(ftsMiss.total).toBe(0);

    const onlyActive = store.listSessions({ filter: { onlyActive: true } });
    expect(onlyActive.sessions.map((s) => s.id)).toEqual(['sess-root' as never]);

    const onlyUnread = store.listSessions({ filter: { onlyUnread: true } });
    expect(onlyUnread.sessions.some((s) => s.id === ('sess-root' as never))).toBe(true);

    const hasErrors = store.listSessions({ filter: { hasErrors: true }, sort: 'errors' });
    expect(hasErrors.total).toBe(2);

    const sqOnly = store.listSessions({ filter: { sessionKind: ['side_question'] } });
    expect(sqOnly.total).toBe(1);
    expect(sqOnly.sessions[0]?.title).toBe('Side Q about cache');
    expect(sqOnly.sessions[0]?.parentId).toBe('sess-root' as never);
    expect(sqOnly.sessions[0]?.projectId).toBe('proj-alpha');
    expect(sqOnly.sessions[0]?.surface).toBe('app');

    const noSubNoSq = store.listSessions({
      filter: { includeSubagents: false, includeSideQuestions: false },
    });
    expect(noSubNoSq.total).toBe(3);

    const detail = store.getSessionDetail('sess-root');
    expect(detail).not.toBeNull();
    expect(detail?.session.environmentName).toBe('wt-feature');
    expect(detail?.session.activeMs).toBe(25_000);
    expect(detail?.session.idleGapCount).toBe(1);
    expect(detail?.session.truncatedCount).toBe(2);
    expect(detail?.turns.some((t) => t.model === UNATTRIBUTED_MODEL_ID)).toBe(true);
    expect(detail?.turns.some((t) => t.model === CHECKPOINT_MODEL_ID)).toBe(true);
    expect(detail?.turns[0]?.latencyMs).toBe(4_000);
    expect(detail?.subagents).toHaveLength(1);
    expect(detail?.subagents[0]?.role).toBe('Indexer Builder');
    expect(detail?.subagents[0]?.subagentState).toBe('alive');
    expect(detail?.sideQuestions).toHaveLength(1);
    expect(detail?.sideQuestions[0]?.title).toBe('Side Q about cache');

    const extras = store.getSessionExtras('sess-root');
    expect(extras).not.toBeNull();
    expect(extras?.artifacts).toEqual([
      { name: 'report.md', kind: 'md', sizeBytes: 8, summary: 'Stats summary', userFacing: true },
    ]);
    expect(extras?.taskLogCount).toBe(1);
    expect(extras?.taskLogs).toEqual(['task-1.log']);
    expect(extras?.stepOutputCount).toBe(1);
    expect(extras?.uploadedFileCount).toBe(1);
    expect(extras?.chapters).toEqual([{ title: 'Initial build', startStep: 0, endStep: 5 }]);
    expect(extras?.messageEdges).toEqual([
      {
        sender: 'sess-root',
        recipient: 'sess-sub',
        priority: 'MESSAGE_PRIORITY_HIGH',
        sourceTool: 'invoke_subagent',
        count: 1,
      },
    ]);
    expect(extras?.hasFullTranscript).toBe(true);
    expect(store.getSessionExtras('missing-id')).toBeNull();

    const fullTurn = store.getTurnFull('sess-root', 1);
    expect(fullTurn.found).toBe(true);
    expect(fullTurn.source).toBe('transcript_full');
    expect(fullTurn.raw?.full_payload).toBe('complete un-truncated turn');
    const fallbackTurn = store.getTurnFull('sess-root', 5);
    expect(fallbackTurn.found).toBe(true);
    expect(fallbackTurn.source).toBe('transcript');
    const missingTurn = store.getTurnFull('sess-root', 999);
    expect(missingTurn.found).toBe(false);
    expect(missingTurn.source).toBe('none');

    const tel = store.getTelemetry();
    expect(tel.mcpServers).toEqual([
      {
        server: 'github',
        calls: 1,
        sessions: 1,
        tools: [{ name: 'list_issues', calls: 1 }],
      },
    ]);
    expect(tel.commandExecutables).toEqual([{ exec: 'git', calls: 1, sessions: 1 }]);
    expect(tel.bypassSandboxCount).toBe(1);
    expect(tel.daemonCommandCount).toBe(0);
    expect(tel.fileExtensions).toEqual([
      { ext: '.md', reads: 1, edits: 0, writes: 0, total: 1 },
      { ext: '.ts', reads: 0, edits: 1, writes: 0, total: 1 },
    ]);
    expect(tel.skillsRead).toEqual([{ skill: 'caveman', reads: 1, sessions: 1 }]);
    expect(tel.planningTools).toEqual([{ name: 'update_steps', calls: 1 }]);
    expect(tel.subagentSpawns).toEqual([{ typeName: 'poteto-agent', model: 'pro', count: 1 }]);
    expect(tel.thinkingByModel).toEqual([
      {
        model: asModelId('gemini-helium-tiered-xhigh'),
        turns: 1,
        thinkingChars: 'deep thought text'.length,
      },
    ]);
    expect(tel.mediaByType).toEqual([{ mimeType: 'image/png', count: 1 }]);
    expect(tel.parallelTurnCount).toBe(1);
    expect(tel.avgToolsPerTurn).toBeCloseTo(6 / 7, 6);

    const rel = store.getReliability();
    expect(rel.totalErrors).toBe(2);
    expect(rel.nonZeroExitCount).toBe(2);
    expect(rel.exitCodes).toEqual([
      { code: 1, count: 1, fieldCount: 0, regexCount: 1 },
      { code: 2, count: 1, fieldCount: 1, regexCount: 0 },
    ]);
    expect(rel.errorsByCategory).toEqual([
      { category: 'exit_code', count: 2 },
      { category: 'planner', count: 1 },
      { category: 'tool_not_found', count: 1 },
    ]);
    expect(rel.latency.userToPlannerP50Ms).toBe(4_000);
    expect(rel.latency.stepP50Ms).toBe(5_000);
    expect(rel.latency.medianActiveSessionMs).toBe(25_000);
    expect(rel.latency.idleGapCount).toBe(1);
    expect(rel.truncatedEvents).toBe(2);
    expect(rel.daemonVersions.length).toBe(1);
    expect(rel.daemonVersions[0]?.version).toBe('2.43.1');
    expect(rel.crashCount).toBe(1);

    const scopes: ExportScope[] = [
      'overview',
      'projects',
      'models',
      'daily',
      'telemetry',
      'reliability',
    ];
    for (const scope of scopes) {
      for (const format of ['json', 'csv'] as const) {
        const exp = store.exportReport({ scope, format });
        expect(exp.filename).toBe(`stats-antigravity-${scope}.${format}`);
        expect(exp.content.length).toBeGreaterThan(0);
        expect(exp.content).not.toContain('secret preview phrase');
        expect(exp.content).not.toContain('secret prompt');
        expect(exp.content).not.toContain('--secret=nope');
        expect(exp.content).not.toContain('SECRET_CSRF_TOKEN');
        expect(exp.content).not.toContain('SECRET MESSAGE BODY');
        if (format === 'json') {
          expect(() => JSON.parse(exp.content)).not.toThrow();
        }
      }
    }

    store.close();
  });

  test('falls back to SQL LIKE search when summaries DB is missing and handles incremental append, rewrite, shrink, and removal', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    const filePath = writeTranscript(antigravityDir, 'sess-1', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:03Z',
        model: 'gemini-4-neon',
        input_tokens: 1_000,
        cache_read_tokens: 0,
        output_tokens: 100,
        truncated_fields: ['content'],
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    expect(store.sync().updated).toBe(1);
    expect(store.sync().updated).toBe(0);

    const likeSearch = store.listSessions({ filter: { search: 'sess-1' } });
    expect(likeSearch.searchMode).toBe('like');
    expect(likeSearch.total).toBe(1);

    expect(likeSearch.sessions[0]?.surface).toBe('unknown');

    appendFileSync(
      filePath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 2,
        created_at: '2026-12-01T10:00:13Z',
        model: 'gemini-4-neon',
        input_tokens: 2_000,
        cache_read_tokens: 500,
        output_tokens: 200,
        truncated_fields: ['thinking'],
      }) + '\n',
      'utf8',
    );
    expect(store.sync().updated).toBe(1);
    const afterAppend = store.getSessionDetail('sess-1')!;
    expect(afterAppend.turns.length).toBe(2);
    expect(afterAppend.session.tokens.input).toBe(3_000);
    expect(afterAppend.session.truncatedCount).toBe(2);
    expect(afterAppend.session.activeMs).toBe(13_000);
    expect(afterAppend.turns[1]?.latencyMs).toBe(10_000);

    appendFileSync(filePath, '{"type":"PLANNER_RESPONSE","step_index":3', 'utf8');
    store.sync();
    expect(store.getOverview().totalTurns).toBe(2);

    writeFileSync(
      filePath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 10,
        created_at: '2026-12-03T12:00:00Z',
        model: 'gemini-4-carbon',
        input_tokens: 500,
        cache_read_tokens: 0,
        output_tokens: 50,
      }) + '\n',
      'utf8',
    );
    expect(store.sync().updated).toBe(1);
    expect(store.getOverview().totalTurns).toBe(1);
    expect(store.getOverview().availableModels).toEqual([asModelId('gemini-4-carbon')]);
    expect(store.getSessionDetail('sess-1')?.session.truncatedCount).toBe(0);

    writeFileSync(
      filePath,
      [
        {
          type: 'PLANNER_RESPONSE',
          step_index: 99,
          created_at: '2026-12-04T12:00:00Z',
          model: 'gemini-4-hydrogen',
          input_tokens: 777,
          cache_read_tokens: 0,
          output_tokens: 77,
        },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 100,
          created_at: '2026-12-04T12:01:00Z',
          model: 'gemini-4-hydrogen',
          input_tokens: 223,
          cache_read_tokens: 0,
          output_tokens: 23,
        },
      ]
        .map((r) => JSON.stringify(r))
        .join('\n') + '\n',
      'utf8',
    );
    expect(store.sync().updated).toBe(1);
    expect(store.getOverview().tokens.input).toBe(1_000);
    expect(store.getOverview().availableModels).toEqual([asModelId('gemini-4-hydrogen')]);

    rmSync(join(antigravityDir, 'brain', 'sess-1'), { recursive: true, force: true });
    expect(store.sync().removed).toBe(1);
    expect(store.getOverview().totalSessions).toBe(0);
    expect(store.getSessionDetail('sess-1')).toBeNull();
    expect(store.getSessionExtras('sess-1')).toBeNull();
    store.close();
  });

  test('preserves truncated_count from turn-less prefix when planner turn appends later', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    const filePath = writeTranscript(antigravityDir, 'sess-trunc-prefix', [
      {
        type: 'GENERIC',
        step_index: 0,
        created_at: '2026-12-01T10:00:00Z',
        truncated_fields: ['content', 'output'],
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getSessionDetail('sess-trunc-prefix')).toBeNull();

    appendFileSync(
      filePath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:05Z',
        model: 'gemini-4-neon',
        input_tokens: 100,
        cache_read_tokens: 0,
        output_tokens: 20,
        truncated_fields: ['thinking'],
      }) + '\n',
      'utf8',
    );
    store.sync();
    expect(store.getSessionDetail('sess-trunc-prefix')?.session.truncatedCount).toBe(3);
    store.close();
  });

  test('detects rewrites past byte 256 for files up to 1 MiB and keeps >1 MiB append incremental', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    const padding = 'x'.repeat(300);
    const filePath = writeTranscript(antigravityDir, 'sess-rewrite', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T10:00:00Z',
        content: padding,
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:05Z',
        model: 'gemini-4-neon',
        input_tokens: 100,
        cache_read_tokens: 0,
        output_tokens: 10,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getOverview().tokens.input).toBe(100);

    writeTranscript(antigravityDir, 'sess-rewrite', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T10:00:00Z',
        content: padding,
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:05Z',
        model: 'gemini-4-carbon',
        input_tokens: 999,
        cache_read_tokens: 0,
        output_tokens: 99,
      },
    ]);
    const future = new Date(Date.now() + 5_000);
    utimesSync(filePath, future, future);

    expect(store.sync().updated).toBe(1);
    expect(store.getOverview().tokens.input).toBe(999);
    expect(store.getOverview().availableModels).toEqual([asModelId('gemini-4-carbon')]);

    const bigPad = 'y'.repeat(1_060_000);
    const bigPath = writeTranscript(antigravityDir, 'sess-big', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T11:00:00Z',
        content: bigPad,
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T11:00:05Z',
        model: 'gemini-4-neon',
        input_tokens: 200,
        cache_read_tokens: 0,
        output_tokens: 20,
      },
    ]);
    expect(store.sync().updated).toBe(1);
    appendFileSync(
      bigPath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 2,
        created_at: '2026-12-01T11:00:10Z',
        model: 'gemini-4-neon',
        input_tokens: 300,
        cache_read_tokens: 0,
        output_tokens: 30,
      }) + '\n',
      'utf8',
    );
    const later = new Date(Date.now() + 10_000);
    utimesSync(bigPath, later, later);
    expect(store.sync().updated).toBe(1);
    expect(store.getSessionDetail('sess-big')?.session.tokens.input).toBe(500);
    store.close();
  });

  test('rebuilds missing sessions row on unchanged branch when turn_events exist', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    writeTranscript(antigravityDir, 'sess-restore', [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:07Z',
        model: 'gemini-4-neon',
        input_tokens: 150,
        cache_read_tokens: 0,
        output_tokens: 15,
        truncated_fields: ['content'],
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getSessionDetail('sess-restore')).not.toBeNull();

    const db = new Database(join(dataDir, 'index.db'));
    db.run("DELETE FROM sessions WHERE conversation_id = 'sess-restore'");
    db.close();

    expect(store.getSessionDetail('sess-restore')).toBeNull();
    store.sync();
    const restored = store.getSessionDetail('sess-restore');
    expect(restored).not.toBeNull();
    expect(restored?.session.activeMs).toBe(7_000);
    expect(restored?.session.truncatedCount).toBe(1);
    expect(restored?.session.tokens.input).toBe(150);
    store.close();
  });

  test('counts only event_kind planner into plannerTurns across sessions, detail, and project detail', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    createSummariesDb(antigravityDir, [
      {
        id: 'sess-turns',
        title: 'Turns test',
        project_id: 'proj-turns',
      },
    ]);
    writeTranscript(antigravityDir, 'sess-turns', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:00Z',
        model: 'gemini-4-neon',
        input_tokens: 100,
        cache_read_tokens: 0,
        output_tokens: 10,
      },
      {
        type: 'CHECKPOINT',
        step_index: 2,
        created_at: '2026-12-01T10:00:05Z',
        input_tokens: 50,
        cache_read_tokens: 0,
        output_tokens: 5,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();

    expect(store.getOverview().totalTurns).toBe(2);
    expect(store.listSessions().sessions[0]?.plannerTurns).toBe(1);
    expect(store.getSessionDetail('sess-turns')?.session.plannerTurns).toBe(1);
    expect(store.getProjectDetail('proj-turns')?.topSessions[0]?.plannerTurns).toBe(1);
    const db = new Database(join(dataDir, 'index.db'));
    const row = db
      .query("SELECT planner_turns FROM sessions WHERE conversation_id = 'sess-turns'")
      .get() as { planner_turns: number };
    db.close();
    expect(row.planner_turns).toBe(1);
    store.close();
  });

  test('migrates v2 to v3 preserving pricing tables and enforces seq primary keys on tool_calls and error_events', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    mkdirSync(dataDir, { recursive: true });
    const preDb = new Database(join(dataDir, 'index.db'));
    preDb.run(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE pricing_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE tool_calls (conversation_id TEXT NOT NULL, byte_offset INTEGER NOT NULL);
      CREATE TABLE error_events (conversation_id TEXT NOT NULL, byte_offset INTEGER NOT NULL);
    `);
    preDb.query('INSERT INTO schema_meta VALUES (?, ?)').run('schema_version', '2');
    preDb
      .query('INSERT INTO pricing_cache VALUES (?, ?, ?, ?, ?, ?)')
      .run('v2-model', 1_000_000, 100_000, 2_000_000, 'litellm', '2026-12-20T00:00:00Z');
    preDb.query('INSERT INTO pricing_meta VALUES (?, ?)').run('last_source', 'litellm');
    preDb.close();

    writeTranscript(antigravityDir, 'sess-pk', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:00Z',
        model: 'v2-model',
        input_tokens: 1_000,
        cache_read_tokens: 0,
        output_tokens: 100,
        tool_calls: [
          { name: 'read_file', args: { Path: JSON.stringify('/repo/a.ts') } },
          { name: 'read_file', args: { Path: JSON.stringify('/repo/b.md') } },
        ],
      },
      {
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-01T10:00:02Z',
        status: 'CANCELED',
        error: 'ENOENT: missing',
        exit_code: 2,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getPricingStatus().catalogSize).toBe(1);
    expect(store.getPricingStatus().lastSource).toBe('litellm');

    const db = new Database(join(dataDir, 'index.db'));
    const ver = db
      .query("SELECT value FROM schema_meta WHERE key = 'schema_version'")
      .get() as { value: string };
    expect(ver.value).toBe('3');

    const toolCols = db.query('PRAGMA table_info(tool_calls)').all() as Array<{
      name: string;
      pk: number;
    }>;
    const toolPk = toolCols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    expect(toolPk).toEqual(['conversation_id', 'byte_offset', 'seq']);

    const errCols = db.query('PRAGMA table_info(error_events)').all() as Array<{
      name: string;
      pk: number;
    }>;
    const errPk = errCols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    expect(errPk).toEqual(['conversation_id', 'byte_offset', 'seq']);

    const toolSeqs = db
      .query("SELECT seq FROM tool_calls WHERE conversation_id = 'sess-pk' ORDER BY seq")
      .all() as Array<{ seq: number }>;
    expect(toolSeqs.map((r) => r.seq)).toEqual([0, 1]);

    const errSeqs = db
      .query("SELECT seq FROM error_events WHERE conversation_id = 'sess-pk' ORDER BY seq")
      .all() as Array<{ seq: number }>;
    expect(errSeqs.map((r) => r.seq)).toEqual([0, 1, 2]);
    db.close();
    store.close();
  });

  test('derives UTC day from offset ISO timestamps in overview daily rollup', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    writeTranscript(antigravityDir, 'sess-tz', [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-01-02T00:30:00+02:00',
        model: 'gemini-4-neon',
        input_tokens: 100,
        cache_read_tokens: 0,
        output_tokens: 10,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getOverview().daily.map((d) => d.day)).toEqual(['2026-01-01']);
    store.close();
  });

  test('chunks SQL IN queries cleanly for more than 500 sessions and FTS matches', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    const total = 510;
    const summaries: Array<{ id: string; title: string; project_id: string }> = [];
    const ftsRows: Array<{ id: string; title: string; user_body: string }> = [];

    for (let i = 0; i < total; i += 1) {
      const id = `sess-bulk-${i}`;
      summaries.push({ id, title: `Bulk ${i}`, project_id: 'proj-bulk' });
      ftsRows.push({ id, title: `Bulk ${i}`, user_body: 'commonbulkterm' });
      writeTranscript(antigravityDir, id, [
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-01T10:00:00Z',
          model: 'gemini-4-neon',
          input_tokens: 10,
          cache_read_tokens: 0,
          output_tokens: 1,
        },
      ]);
    }
    createSummariesDb(antigravityDir, summaries, { ftsRows });

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    const filter = { search: 'commonbulkterm' };
    expect(store.getOverview(filter).totalSessions).toBe(total);
    expect(store.listSessions({ filter, limit: 10 }).total).toBe(total);
    expect(store.getProjectDetail('proj-bulk', filter)?.project.sessions).toBe(total);
    expect(store.getReliability(filter).totalErrors).toBe(0);
    store.close();
  });

  test('backfills prefix turn_events.latency_ms on out-of-order append to match full sync', () => {
    const { antigravityDir, antigravityCliDir, configDir, dataDir } = createFixture();
    const convId = 'sess-ooo-latency';
    const file = writeTranscript(antigravityDir, convId, [
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: '2026-12-01T10:00:00.000Z',
        content: 'start',
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-01T10:00:10.000Z',
        model: 'gemini-4-neon',
        input_tokens: 10,
        cache_read_tokens: 0,
        output_tokens: 1,
      },
    ]);

    const store = new StatsStore({ antigravityDir, antigravityCliDir, configDir, dataDir });
    store.sync();
    expect(store.getSessionDetail(convId)?.turns.map((t) => [t.stepIndex, t.latencyMs])).toEqual([
      [1, 10_000],
    ]);

    const earlierLine =
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 2,
        created_at: '2026-12-01T10:00:04.000Z',
        model: 'gemini-4-neon',
        input_tokens: 10,
        cache_read_tokens: 0,
        output_tokens: 1,
      }) + '\n';
    appendFileSync(file, earlierLine, 'utf8');
    const st = statSync(file);
    utimesSync(file, new Date(st.mtimeMs + 2000), new Date(st.mtimeMs + 2000));

    store.sync();
    const incLatencies = store
      .getSessionDetail(convId)
      ?.turns.map((t) => [t.stepIndex, t.latencyMs]);

    store.sync({ full: true });
    const fullLatencies = store
      .getSessionDetail(convId)
      ?.turns.map((t) => [t.stepIndex, t.latencyMs]);

    expect(incLatencies).toEqual(fullLatencies);
    expect(incLatencies).toEqual([
      [1, 6_000],
      [2, 4_000],
    ]);
    store.close();
  });
});
