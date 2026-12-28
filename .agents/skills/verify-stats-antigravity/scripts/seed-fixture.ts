import { Database } from 'bun:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const PRIVACY_SENTINELS = {
  csrfToken: 'VERIFY_FAKE_CSRF_SENTINEL_9f8e7d',
  prompt: 'VERIFY_FAKE_PROMPT_SENTINEL_a1b2c3',
  preview: 'VERIFY_FAKE_PREVIEW_SENTINEL_d4e5f6',
  commandArg: 'VERIFY_FAKE_CMD_ARG_SENTINEL_g7h8i9',
  messageBody: 'VERIFY_FAKE_MSG_BODY_SENTINEL_j0k1l2',
} as const;

export const FIXTURE_IDS = {
  projectId: 'proj-verify-alpha',
  rootSessionId: 'verify-sess-root',
  subagentSessionId: 'verify-sess-sub',
  sideQuestionId: 'verify-sess-sq',
  unpricedModel: 'verify-unpriced-model',
  pricedModel: 'gemini-4-neon',
  ftsTerm: 'verifyuniqueftsphrase',
} as const;

export interface SeedFixtureResult {
  runDir: string;
  antigravityDir: string;
  dataDir: string;
  sentinels: typeof PRIVACY_SENTINELS;
  ids: typeof FIXTURE_IDS;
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

function encodeChapter(startStep: number, endStep: number, title: string): Uint8Array {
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
  return new Uint8Array([...encodeVarint(1 * 8 + 2), ...encodeVarint(entry.length), ...entry]);
}

function writeTranscript(
  antigravityDir: string,
  conversationId: string,
  rows: unknown[],
  filename = 'transcript.jsonl',
): void {
  const logDir = join(antigravityDir, 'brain', conversationId, '.system_generated', 'logs');
  mkdirSync(logDir, { recursive: true });
  writeFileSync(
    join(logDir, filename),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8',
  );
}

export function seedFixture(runDirInput: string): SeedFixtureResult {
  const runDir = resolve(runDirInput);
  const antigravityDir = join(runDir, 'antigravity');
  const cliDir = join(runDir, 'antigravity-cli');
  const configDir = join(runDir, 'config');
  const dataDir = join(runDir, 'data');

  mkdirSync(join(antigravityDir, 'brain'), { recursive: true });
  mkdirSync(join(antigravityDir, 'annotations'), { recursive: true });
  mkdirSync(join(antigravityDir, 'chapter_titles'), { recursive: true });
  mkdirSync(join(antigravityDir, 'daemon'), { recursive: true });
  mkdirSync(join(antigravityDir, 'crashes'), { recursive: true });
  mkdirSync(join(cliDir, 'brain'), { recursive: true });
  mkdirSync(join(configDir, 'projects'), { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  const indexDb = new Database(join(dataDir, 'index.db'));
  try {
    indexDb.run(`
      CREATE TABLE IF NOT EXISTS pricing_cache (
        canonical_id TEXT PRIMARY KEY,
        input_per_1m INTEGER NOT NULL,
        cache_read_per_1m INTEGER NOT NULL,
        output_per_1m INTEGER NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pricing_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    const nowIso = new Date().toISOString();
    indexDb
      .query(
        'INSERT OR REPLACE INTO pricing_cache VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(FIXTURE_IDS.pricedModel, 1_500_000, 150_000, 7_500_000, 'openrouter', nowIso);
    indexDb
      .query('INSERT OR REPLACE INTO pricing_meta VALUES (?, ?)')
      .run('last_success_at', nowIso);
    indexDb
      .query('INSERT OR REPLACE INTO pricing_meta VALUES (?, ?)')
      .run('last_source', 'openrouter');
  } finally {
    indexDb.close();
  }

  writeFileSync(
    join(configDir, 'projects', `${FIXTURE_IDS.projectId}.json`),
    JSON.stringify({
      id: FIXTURE_IDS.projectId,
      name: 'Verify Alpha',
      projectResources: {
        resources: [{ folderUri: 'file:///C:/verify/alpha' }],
      },
      environments: {
        environments: [
          {
            name: 'wt-verify',
            resources: { resources: [{ folderUri: 'file:///C:/verify/alpha-wt' }] },
          },
        ],
      },
      isWorkspaceOnly: false,
      sidecar: { port: 4321 },
    }),
    'utf8',
  );

  writeFileSync(
    join(antigravityDir, 'annotations', `${FIXTURE_IDS.rootSessionId}.pbtxt`),
    `last_user_view_time: "2026-12-20T10:00:30.000Z" side_question_cascade_ids: "${FIXTURE_IDS.sideQuestionId}" side_question_titles: { key: "${FIXTURE_IDS.sideQuestionId}" value: "Verify side question" }`,
    'utf8',
  );

  writeFileSync(
    join(antigravityDir, 'daemon', 'hub_9001.json'),
    JSON.stringify({
      lsVersion: '2.43.1',
      pid: 9001,
      csrfToken: PRIVACY_SENTINELS.csrfToken,
    }),
    'utf8',
  );
  writeFileSync(
    join(antigravityDir, 'crashes', 'crash_9002_verify.log'),
    'synthetic crash log for verification\n',
    'utf8',
  );

  const sumDb = new Database(join(antigravityDir, 'conversation_summaries.db'));
  try {
    sumDb.run(`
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
      );
      CREATE TABLE conversation_parents (
        conversation_id TEXT PRIMARY KEY,
        parent_id TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE VIRTUAL TABLE conversations_fts USING fts5(
        conversation_id UNINDEXED,
        chunk_index UNINDEXED,
        title,
        workspace,
        project,
        user_body,
        agent_body
      );
    `);

    const insertSummary = sumDb.query(`
      INSERT INTO conversation_summaries (
        conversation_id, title, preview, step_count, workspace_uris, source,
        project_id, nesting_depth, status, not_fully_idle, pinned, has_waiting_steps,
        last_user_input_time
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertSummary.run(
      FIXTURE_IDS.rootSessionId,
      'Verify root session',
      PRIVACY_SENTINELS.preview,
      6,
      JSON.stringify(['file:///C:/verify/alpha-wt']),
      '',
      FIXTURE_IDS.projectId,
      0,
      'RUNNING',
      1,
      1,
      0,
      '2026-12-20T10:00:00Z',
    );
    insertSummary.run(
      FIXTURE_IDS.subagentSessionId,
      'Verify subagent session',
      'subagent task',
      2,
      '[]',
      '',
      FIXTURE_IDS.projectId,
      1,
      'DONE',
      0,
      0,
      0,
      '2026-12-20T10:01:00Z',
    );
    sumDb
      .query('INSERT INTO conversation_parents VALUES (?, ?)')
      .run(FIXTURE_IDS.subagentSessionId, FIXTURE_IDS.rootSessionId);
    const insertFts = sumDb.query(
      'INSERT INTO conversations_fts VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertFts.run(
      FIXTURE_IDS.rootSessionId,
      0,
      'Verify root session',
      'verify/alpha-wt',
      'Verify Alpha',
      FIXTURE_IDS.ftsTerm,
      '',
    );
    insertFts.run(
      FIXTURE_IDS.subagentSessionId,
      1,
      'Verify subagent session',
      '',
      'Verify Alpha',
      '',
      '',
    );
  } finally {
    sumDb.close();
  }

  const rootBrain = join(antigravityDir, 'brain', FIXTURE_IDS.rootSessionId);
  mkdirSync(join(rootBrain, '.system_generated', 'subagents'), { recursive: true });
  mkdirSync(join(rootBrain, '.system_generated', 'messages'), { recursive: true });
  mkdirSync(join(rootBrain, '.system_generated', 'tasks'), { recursive: true });
  mkdirSync(join(rootBrain, '.system_generated', 'steps', '1'), { recursive: true });
  mkdirSync(join(rootBrain, '.user_uploaded'), { recursive: true });

  writeFileSync(
    join(rootBrain, '.system_generated', 'subagents', `${FIXTURE_IDS.subagentSessionId}.json`),
    JSON.stringify({
      conversationId: FIXTURE_IDS.subagentSessionId,
      spawnStepIndex: 1,
      state: 'SUBAGENT_STATE_ALIVE',
      subagentDescriptor: { typeName: 'poteto-agent', role: 'Fixture Worker' },
    }),
    'utf8',
  );
  writeFileSync(
    join(rootBrain, '.system_generated', 'messages', 'msg-1.json'),
    JSON.stringify({
      id: 'msg-1',
      sender: FIXTURE_IDS.rootSessionId,
      recipient: FIXTURE_IDS.subagentSessionId,
      priority: 'MESSAGE_PRIORITY_HIGH',
      timestamp: '2026-12-20T10:00:05Z',
      content: PRIVACY_SENTINELS.messageBody,
      sourceMetadata: { tool: { toolCall: { name: 'invoke_subagent' } } },
    }),
    'utf8',
  );
  writeFileSync(join(rootBrain, 'verify-report.md'), '# Verify Report\n', 'utf8');
  writeFileSync(
    join(rootBrain, 'verify-report.md.metadata.json'),
    JSON.stringify({ summary: 'Verification report artifact', userFacing: true }),
    'utf8',
  );
  writeFileSync(join(rootBrain, '.system_generated', 'tasks', 'task-1.log'), 'done\n', 'utf8');
  writeFileSync(join(rootBrain, '.user_uploaded', 'sample.png'), 'png', 'utf8');
  writeFileSync(
    join(antigravityDir, 'chapter_titles', `${FIXTURE_IDS.rootSessionId}.pb`),
    encodeChapter(0, 5, 'Initial verification pass'),
  );

  writeTranscript(antigravityDir, FIXTURE_IDS.rootSessionId, [
    {
      type: 'USER_INPUT',
      step_index: 0,
      created_at: '2026-12-20T10:00:00.000Z',
      content: PRIVACY_SENTINELS.prompt,
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-20T10:00:04.000Z',
      model: FIXTURE_IDS.pricedModel,
      input_tokens: 100_000,
      cache_read_tokens: 200_000,
      output_tokens: 10_000,
      thinking: 'fixture thought trace',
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
            CommandLine: JSON.stringify(`git status --token=${PRIVACY_SENTINELS.commandArg}`),
            BypassSandbox: 'true',
            IsDaemon: 'false',
          },
        },
        {
          name: 'read_file',
          args: { Path: JSON.stringify('/repo/skills/verify-demo/SKILL.md') },
        },
        {
          name: 'invoke_subagent',
          args: { TypeName: '"poteto-agent"', Model: '"inherit"' },
        },
      ],
    },
    {
      type: 'GENERIC',
      step_index: 2,
      created_at: '2026-12-20T10:00:08.000Z',
      exit_code: 2,
    },
    {
      type: 'GENERIC',
      step_index: 3,
      created_at: '2026-12-20T10:00:12.000Z',
      status: 'ERROR',
      error: 'ENOENT: missing verify file',
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 4,
      created_at: '2026-12-20T10:00:16.000Z',
      input_tokens: 1_200,
      cache_read_tokens: 300,
      output_tokens: 400,
    },
    {
      type: 'CHECKPOINT',
      step_index: 5,
      created_at: '2026-12-20T10:00:20.000Z',
      input_tokens: 600,
      cache_read_tokens: 0,
      output_tokens: 100,
    },
  ]);

  writeTranscript(
    antigravityDir,
    FIXTURE_IDS.rootSessionId,
    [
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-20T10:00:04.000Z',
        full_turn_marker: 'verify-full-transcript-hit',
      },
    ],
    'transcript_full.jsonl',
  );

  writeTranscript(antigravityDir, FIXTURE_IDS.subagentSessionId, [
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-20T10:01:00.000Z',
      model: FIXTURE_IDS.unpricedModel,
      input_tokens: 25_000,
      cache_read_tokens: 0,
      output_tokens: 2_500,
      tool_calls: [
        {
          name: 'edit_file',
          args: { Path: JSON.stringify('/repo/src/sample.ts') },
        },
      ],
    },
  ]);

  writeTranscript(antigravityDir, FIXTURE_IDS.sideQuestionId, [
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-20T10:02:00.000Z',
      model: FIXTURE_IDS.pricedModel,
      input_tokens: 5_000,
      cache_read_tokens: 0,
      output_tokens: 500,
    },
  ]);

  return {
    runDir,
    antigravityDir,
    dataDir,
    sentinels: PRIVACY_SENTINELS,
    ids: FIXTURE_IDS,
  };
}

if (import.meta.main) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: bun .agents/skills/verify-stats-antigravity/scripts/seed-fixture.ts <run-dir>');
    process.exit(1);
  }
  const result = seedFixture(target);
  console.log(JSON.stringify(result, null, 2));
}
