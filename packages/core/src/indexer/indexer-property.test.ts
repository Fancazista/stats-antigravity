import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import * as fc from 'fast-check';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StatsStore } from '../index.ts';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

type LineKind = 'planner' | 'checkpoint' | 'trunc_generic' | 'tool_call' | 'error';

type FileOp =
  | { kind: 'append'; line: LineKind; partial?: boolean }
  | { kind: 'rewrite'; lines: LineKind[]; padLen: number }
  | { kind: 'shrink'; lines: LineKind[] }
  | { kind: 'remove' }
  | { kind: 'sync' };

const CONV_ID = 'prop-sess-1';
const BASE_MS = Date.parse('2026-12-01T10:00:00.000Z');
const MAX_REWRITE_BYTES = 1_048_576;

function makeTranscriptLine(kind: LineKind, stepIndex: number, seqTick: number, padLen = 0): string {
  const createdAt = new Date(BASE_MS + seqTick * 1000).toISOString();
  const pad = padLen > 0 ? 'p'.repeat(padLen) : undefined;
  switch (kind) {
    case 'planner':
      return JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: stepIndex,
        created_at: createdAt,
        model: 'gemini-4-neon',
        input_tokens: 100 + stepIndex,
        cache_read_tokens: 20,
        output_tokens: 10,
        ...(pad ? { content: pad } : {}),
      });
    case 'checkpoint':
      return JSON.stringify({
        type: 'CHECKPOINT',
        step_index: stepIndex,
        created_at: createdAt,
        input_tokens: 50 + stepIndex,
        cache_read_tokens: 0,
        output_tokens: 5,
      });
    case 'trunc_generic':
      return JSON.stringify({
        type: 'GENERIC',
        step_index: stepIndex,
        created_at: createdAt,
        truncated_fields: ['content', 'output'],
        ...(pad ? { content: pad } : {}),
      });
    case 'tool_call':
      return JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: stepIndex,
        created_at: createdAt,
        model: 'gemini-4-carbon',
        input_tokens: 80,
        cache_read_tokens: 10,
        output_tokens: 8,
        tool_calls: [
          { name: 'read_file', args: { Path: JSON.stringify('/repo/a.ts') } },
          { name: 'run_command', args: { CommandLine: JSON.stringify('git status') } },
        ],
      });
    case 'error':
      return JSON.stringify({
        type: 'GENERIC',
        step_index: stepIndex,
        created_at: createdAt,
        status: 'ERROR',
        error: 'ENOENT: missing file',
        exit_code: 2,
      });
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

interface DbSnapshot {
  sessions: {
    count: number;
    plannerTurns: number;
    errorCount: number;
    nonZeroExitCount: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    truncatedCount: number;
  };
  turnEvents: {
    count: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    truncatedCount: number;
  };
  toolCallsCount: number;
  errorEventsCount: number;
}

function readSnapshot(dataDir: string): DbSnapshot {
  const db = new Database(join(dataDir, 'index.db'), { readonly: true });
  try {
    const s = db
      .query(`
        SELECT COUNT(*) AS count,
               COALESCE(SUM(planner_turns), 0) AS planner_turns,
               COALESCE(SUM(error_count), 0) AS error_count,
               COALESCE(SUM(non_zero_exit_count), 0) AS non_zero_exit_count,
               COALESCE(SUM(input_tokens), 0) AS input_tokens,
               COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
               COALESCE(SUM(output_tokens), 0) AS output_tokens,
               COALESCE(SUM(truncated_count), 0) AS truncated_count
        FROM sessions
      `)
      .get() as {
      count: number;
      planner_turns: number;
      error_count: number;
      non_zero_exit_count: number;
      input_tokens: number;
      cache_read_tokens: number;
      output_tokens: number;
      truncated_count: number;
    };
    const t = db
      .query(`
        SELECT COUNT(*) AS count,
               COALESCE(SUM(input_tokens), 0) AS input_tokens,
               COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
               COALESCE(SUM(output_tokens), 0) AS output_tokens,
               COALESCE(SUM(truncated_count), 0) AS truncated_count
        FROM turn_events
      `)
      .get() as {
      count: number;
      input_tokens: number;
      cache_read_tokens: number;
      output_tokens: number;
      truncated_count: number;
    };
    const tools = db.query('SELECT COUNT(*) AS count FROM tool_calls').get() as { count: number };
    const errs = db.query('SELECT COUNT(*) AS count FROM error_events').get() as { count: number };
    return {
      sessions: {
        count: s.count,
        plannerTurns: s.planner_turns,
        errorCount: s.error_count,
        nonZeroExitCount: s.non_zero_exit_count,
        inputTokens: s.input_tokens,
        cacheReadTokens: s.cache_read_tokens,
        outputTokens: s.output_tokens,
        truncatedCount: s.truncated_count,
      },
      turnEvents: {
        count: t.count,
        inputTokens: t.input_tokens,
        cacheReadTokens: t.cache_read_tokens,
        outputTokens: t.output_tokens,
        truncatedCount: t.truncated_count,
      },
      toolCallsCount: tools.count,
      errorEventsCount: errs.count,
    };
  } finally {
    db.close();
  }
}

const lineKindArb = fc.constantFrom<LineKind>(
  'planner',
  'checkpoint',
  'trunc_generic',
  'tool_call',
  'error',
);

const opArb: fc.Arbitrary<FileOp> = fc.oneof(
  fc.record({
    kind: fc.constant<'append'>('append'),
    line: lineKindArb,
    partial: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant<'rewrite'>('rewrite'),
    lines: fc.array(lineKindArb, { minLength: 1, maxLength: 6 }),
    padLen: fc.constantFrom(0, 64, 400),
  }),
  fc.record({
    kind: fc.constant<'shrink'>('shrink'),
    lines: fc.array(lineKindArb, { minLength: 0, maxLength: 2 }),
  }),
  fc.record({ kind: fc.constant<'remove'>('remove') }),
  fc.record({ kind: fc.constant<'sync'>('sync') }),
);

interface TestWorkspace {
  antigravityDir: string;
  cliDir: string;
  configDir: string;
  incDataDir: string;
  fullDataDir: string;
  logDir: string;
  filePath: string;
  incStore: StatsStore;
}

function createTestWorkspace(): TestWorkspace {
  const root = mkdtempSync(join(tmpdir(), 'stats-ag-prop-'));
  tempDirs.push(root);
  const antigravityDir = join(root, 'antigravity');
  const cliDir = join(root, 'antigravity-cli');
  const configDir = join(root, 'config');
  const incDataDir = join(root, 'data-inc');
  const fullDataDir = join(root, 'data-full');
  const logDir = join(antigravityDir, 'brain', CONV_ID, '.system_generated', 'logs');
  const filePath = join(logDir, 'transcript.jsonl');

  mkdirSync(join(antigravityDir, 'brain'), { recursive: true });
  mkdirSync(join(cliDir, 'brain'), { recursive: true });
  mkdirSync(join(configDir, 'projects'), { recursive: true });

  const incStore = new StatsStore({
    antigravityDir,
    antigravityCliDir: cliDir,
    configDir,
    dataDir: incDataDir,
  });

  return {
    antigravityDir,
    cliDir,
    configDir,
    incDataDir,
    fullDataDir,
    logDir,
    filePath,
    incStore,
  };
}

function assertMatchesFullSync(ws: TestWorkspace): void {
  ws.incStore.sync();
  const incSnap = readSnapshot(ws.incDataDir);

  ws.incStore.sync();
  const incResyncSnap = readSnapshot(ws.incDataDir);
  expect(incResyncSnap).toEqual(incSnap);

  const fullStore = new StatsStore({
    antigravityDir: ws.antigravityDir,
    antigravityCliDir: ws.cliDir,
    configDir: ws.configDir,
    dataDir: ws.fullDataDir,
  });
  try {
    fullStore.sync({ full: true });
    const fullSnap = readSnapshot(ws.fullDataDir);
    expect(incSnap).toEqual(fullSnap);
  } finally {
    fullStore.close();
  }

  const db = new Database(join(ws.incDataDir, 'index.db'), { readonly: true });
  try {
    const state = db
      .query('SELECT byte_offset, file_size FROM sync_state WHERE conversation_id = ?')
      .get(CONV_ID) as { byte_offset: number; file_size: number } | null;
    if (state) {
      expect(state.byte_offset).toBeLessThanOrEqual(state.file_size);
    }
  } finally {
    db.close();
  }
}

describe('StatsStore incremental sync differential property', () => {
  test('matches fresh full sync across random appends, rewrites, shrinks, and removals', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 12 }), (ops) => {
        const ws = createTestWorkspace();
        let pendingPartialRest = '';
        let stepCounter = 0;
        let mtimeSec = Math.floor(Date.now() / 1000) + 10;

        const touch = () => {
          mtimeSec += 2;
          const dt = new Date(mtimeSec * 1000);
          utimesSync(ws.filePath, dt, dt);
        };

        try {
          for (const op of ops) {
            switch (op.kind) {
              case 'append': {
                mkdirSync(ws.logDir, { recursive: true });
                if (pendingPartialRest) {
                  appendFileSync(ws.filePath, pendingPartialRest + '\n', 'utf8');
                  pendingPartialRest = '';
                } else {
                  const fullLine = makeTranscriptLine(op.line, stepCounter, stepCounter);
                  stepCounter += 1;
                  if (op.partial) {
                    const cut = Math.max(1, Math.floor(fullLine.length / 2));
                    appendFileSync(ws.filePath, fullLine.slice(0, cut), 'utf8');
                    pendingPartialRest = fullLine.slice(cut);
                  } else {
                    appendFileSync(ws.filePath, fullLine + '\n', 'utf8');
                  }
                }
                touch();
                break;
              }
              case 'rewrite': {
                mkdirSync(ws.logDir, { recursive: true });
                const content =
                  op.lines
                    .map((line, idx) =>
                      makeTranscriptLine(line, stepCounter + idx, stepCounter + idx, idx === 0 ? op.padLen : 0),
                    )
                    .join('\n') + '\n';
                stepCounter += op.lines.length;
                if (Buffer.byteLength(content, 'utf8') <= MAX_REWRITE_BYTES) {
                  writeFileSync(ws.filePath, content, 'utf8');
                  pendingPartialRest = '';
                  touch();
                }
                break;
              }
              case 'shrink': {
                if (existsSync(ws.filePath)) {
                  const content =
                    op.lines.length === 0
                      ? ''
                      : op.lines
                          .map((line, idx) => makeTranscriptLine(line, stepCounter + idx, stepCounter + idx))
                          .join('\n') + '\n';
                  stepCounter += op.lines.length;
                  writeFileSync(ws.filePath, content, 'utf8');
                  pendingPartialRest = '';
                  touch();
                }
                break;
              }
              case 'remove': {
                pendingPartialRest = '';
                rmSync(join(ws.antigravityDir, 'brain', CONV_ID), { recursive: true, force: true });
                break;
              }
              case 'sync': {
                ws.incStore.sync();
                break;
              }
              default: {
                const exhaustive: never = op;
                return exhaustive;
              }
            }
          }

          assertMatchesFullSync(ws);
        } finally {
          ws.incStore.close();
        }
      }),
      { numRuns: 60 },
    );
  });

  test('re-parses when a transcript line is rewritten with same-or-larger size', () => {
    const ws = createTestWorkspace();
    try {
      mkdirSync(ws.logDir, { recursive: true });
      const initial = makeTranscriptLine('planner', 0, 0) + '\n';
      const rewritten =
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          step_index: 0,
          created_at: new Date(BASE_MS).toISOString(),
          model: 'gemini-4-carbon',
          input_tokens: 250,
          cache_read_tokens: 45,
          output_tokens: 30,
          content: 'r'.repeat(32),
        }) + '\n';
      expect(Buffer.byteLength(rewritten, 'utf8')).toBeGreaterThanOrEqual(
        Buffer.byteLength(initial, 'utf8'),
      );

      let mtimeSec = Math.floor(Date.now() / 1000) + 10;
      const touch = () => {
        mtimeSec += 2;
        const dt = new Date(mtimeSec * 1000);
        utimesSync(ws.filePath, dt, dt);
      };

      writeFileSync(ws.filePath, initial, 'utf8');
      touch();
      ws.incStore.sync();

      writeFileSync(ws.filePath, rewritten, 'utf8');
      touch();
      assertMatchesFullSync(ws);
    } finally {
      ws.incStore.close();
    }
  });
});
