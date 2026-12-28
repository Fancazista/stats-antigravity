import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  loadSummaries,
  parseSummarySurface,
  parseWorkspaceUris,
  searchConversationsFts,
} from './summaries.ts';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'stats-ag-summaries-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('summaries source', () => {
  function createSummariesDb(filePath: string): Database {
    const db = new Database(filePath);
    db.run(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        preview TEXT NOT NULL DEFAULT '',
        step_count INTEGER NOT NULL DEFAULT 0,
        last_modified_time TEXT NOT NULL DEFAULT '',
        workspace_uris TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        project_id TEXT NOT NULL DEFAULT '',
        agent_name TEXT NOT NULL DEFAULT '',
        parent_conversation_id TEXT NOT NULL DEFAULT '',
        nesting_depth INTEGER NOT NULL DEFAULT 0,
        not_fully_idle NUMERIC NOT NULL DEFAULT 0,
        killed NUMERIC NOT NULL DEFAULT 0,
        last_user_input_time TEXT NOT NULL DEFAULT '',
        app_data_dir TEXT NOT NULL DEFAULT '',
        non_top_level NUMERIC NOT NULL DEFAULT 0,
        pinned NUMERIC NOT NULL DEFAULT 0,
        has_waiting_steps NUMERIC NOT NULL DEFAULT 0,
        spawner_conversation_id TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE conversation_parents (
        conversation_id TEXT PRIMARY KEY,
        parent_id TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE conversations_fts USING fts5(
        conversation_id UNINDEXED,
        chunk_index UNINDEXED,
        title,
        workspace,
        project,
        user_body,
        agent_body,
        tokenize = 'unicode61 remove_diacritics 2',
        prefix = '1 2 3'
      );
    `);
    return db;
  }

  test('loads summaries, merges conversation_parents, and handles missing DBs gracefully', () => {
    const dir = makeTempDir();
    const db1Path = join(dir, 'app.db');
    const db2Path = join(dir, 'cli.db');
    const missingPath = join(dir, 'does-not-exist.db');

    const db1 = createSummariesDb(db1Path);
    db1
      .query(
        `INSERT INTO conversation_summaries (
          conversation_id, title, preview, step_count, last_modified_time,
          workspace_uris, status, source, project_id, agent_name,
          parent_conversation_id, nesting_depth, not_fully_idle, killed,
          last_user_input_time, app_data_dir, non_top_level, pinned,
          has_waiting_steps, spawner_conversation_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'c1',
        'Main Thread',
        'first preview',
        42,
        '2026-12-21T12:00:00Z',
        JSON.stringify(['file:///repo/a']),
        'IDLE',
        '',
        'proj-1',
        'main',
        '',
        0,
        1,
        0,
        '2026-12-21T11:55:00Z',
        'C:/Users/Alice/.gemini/antigravity',
        0,
        1,
        1,
        '',
      );
    db1
      .query(
        `INSERT INTO conversation_summaries (
          conversation_id, title, source, parent_conversation_id, spawner_conversation_id,
          nesting_depth, non_top_level, killed, last_modified_time
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('c2', 'Child', '', '', 'c1', 1, 1, 1, '2026-12-21T12:01:00Z');
    db1
      .query('INSERT INTO conversation_parents (conversation_id, parent_id) VALUES (?, ?)')
      .run('c2', 'c1');
    db1
      .query('INSERT INTO conversation_parents (conversation_id, parent_id) VALUES (?, ?)')
      .run('c3', 'c1');
    db1.close();

    const db2 = createSummariesDb(db2Path);
    db2
      .query(
        `INSERT INTO conversation_summaries (
          conversation_id, title, source, step_count, last_modified_time
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run('c4', 'CLI Session', 'CORTEX_TRAJECTORY_SOURCE_CLI', 7, '2026-12-22T09:00:00Z');
    db2.close();

    const loaded = loadSummaries([missingPath, db1Path, db2Path]);
    expect(loaded.size).toBe(4);
    expect(loaded.get('c1')).toEqual({
      conversationId: 'c1',
      title: 'Main Thread',
      preview: 'first preview',
      stepCount: 42,
      source: '',
      projectId: 'proj-1',
      workspaceUris: ['file:///repo/a'],
      agentName: 'main',
      parentId: null,
      spawnerId: null,
      nestingDepth: 0,
      nonTopLevel: false,
      status: 'IDLE',
      notFullyIdle: true,
      killed: false,
      pinned: true,
      hasWaitingSteps: true,
      lastModifiedAt: '2026-12-21T12:00:00Z',
      lastUserInputAt: '2026-12-21T11:55:00Z',
      appDataDir: 'C:/Users/Alice/.gemini/antigravity',
    });
    expect(loaded.get('c2')?.parentId).toBe('c1');
    expect(loaded.get('c2')?.spawnerId).toBe('c1');
    expect(loaded.get('c2')?.killed).toBe(true);
    expect(loaded.get('c2')?.nonTopLevel).toBe(true);
    expect(loaded.get('c3')?.parentId).toBe('c1');
    expect(loaded.get('c4')?.source).toBe('CORTEX_TRAJECTORY_SOURCE_CLI');
  });

  test('searches conversations_fts safely and returns null when DB or table is missing', () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'fts.db');
    const noFtsPath = join(dir, 'no-fts.db');

    const db = createSummariesDb(dbPath);
    const ins = db.prepare(
      'INSERT INTO conversations_fts (conversation_id, chunk_index, title, workspace, project, user_body, agent_body) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    ins.run('c1', 0, 'Pricing Engine', 'stats-antigravity', 'stats', 'micro dollars', 'cache savings');
    ins.run('c1', 1, 'Pricing Engine', 'stats-antigravity', 'stats', 'sentinel model', 'unpriced');
    ins.run('c2', 0, 'Auth Bugfix', 'web-app', 'web', 'login timeout', 'session retry');
    ins.finalize();
    db.close();

    const noFts = new Database(noFtsPath);
    noFts.run('CREATE TABLE dummy (id TEXT)');
    noFts.close();

    expect(searchConversationsFts(join(dir, 'missing.db'), 'pricing')).toBeNull();
    expect(searchConversationsFts(noFtsPath, 'pricing')).toBeNull();
    expect(searchConversationsFts(dbPath, 'pricing')).toEqual(['c1']);
    expect(searchConversationsFts(dbPath, 'stats')).toEqual(['c1']);
    expect(searchConversationsFts(dbPath, '"cache" OR title:foo NOT *')).toEqual([]);
    expect(searchConversationsFts(dbPath, '   """   ')).toEqual([]);
    expect(searchConversationsFts(dbPath, 'cach', 1)).toEqual(['c1']);
  });

  test('parseSummarySurface maps known Antigravity sources', () => {
    expect(parseSummarySurface('CORTEX_TRAJECTORY_SOURCE_CLI')).toBe('cli');
    expect(parseSummarySurface('')).toBe('app');
    expect(parseSummarySurface('CORTEX_TRAJECTORY_SOURCE_IDE')).toBe('ide');
    expect(parseSummarySurface('vscode_ide_client')).toBe('ide');
    expect(parseSummarySurface('SOMETHING_ELSE')).toBe('unknown');
  });

  test('parseWorkspaceUris parses string array and rejects malformed values', () => {
    expect(parseWorkspaceUris('["file:///a","file:///b"]')).toEqual([
      'file:///a',
      'file:///b',
    ]);
    expect(parseWorkspaceUris('["file:///a", 42, null]')).toEqual(['file:///a']);
    expect(parseWorkspaceUris('')).toEqual([]);
    expect(parseWorkspaceUris('{bad')).toEqual([]);
    expect(parseWorkspaceUris('{"a":1}')).toEqual([]);
  });
});
