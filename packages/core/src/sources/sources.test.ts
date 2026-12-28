import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asConversationId, DEFAULT_CLI_PROJECT_ID, OUTSIDE_PROJECT_ID } from '../types.ts';
import { loadAnnotations } from './annotations.ts';
import { loadSessionArtifactsInfo, readFullTurn } from './artifacts.ts';
import { decodeChapterTitlesBuffer, loadSessionChapters } from './chapters.ts';
import { loadDaemonVersions } from './daemon.ts';
import {
  createOutsideProjectRecord,
  loadProjectRegistry,
  normalizeWorkspaceUri,
  resolveProjectForSession,
  workspaceBasename,
} from './projects.ts';
import { loadAgentMessagesForSession, loadSubagentsForSession } from './subagents.ts';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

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

function encodeTag(fieldNumber: number, wireType: number): number[] {
  return encodeVarint(fieldNumber * 8 + wireType);
}

function encodeBytesField(fieldNumber: number, bytes: Uint8Array | number[]): number[] {
  const arr = Array.from(bytes);
  return [...encodeTag(fieldNumber, 2), ...encodeVarint(arr.length), ...arr];
}

function encodeChapter(opts: {
  startStep?: number;
  endStep?: number;
  title?: string;
  includeTimestamp?: boolean;
}): number[] {
  const entry: number[] = [];
  if (opts.startStep !== undefined) {
    entry.push(...encodeTag(1, 0), ...encodeVarint(opts.startStep));
  }
  if (opts.endStep !== undefined) {
    entry.push(...encodeTag(2, 0), ...encodeVarint(opts.endStep));
  }
  if (opts.title !== undefined) {
    entry.push(...encodeBytesField(3, new TextEncoder().encode(opts.title)));
  }
  if (opts.includeTimestamp) {
    const ts = [
      ...encodeTag(1, 0),
      ...encodeVarint(1798067087),
      ...encodeTag(2, 0),
      ...encodeVarint(949153700),
    ];
    entry.push(...encodeBytesField(4, ts));
  }
  return encodeBytesField(1, entry);
}

describe('projects', () => {
  test('normalizeWorkspaceUri and workspaceBasename handle Windows drive casing, percent-encoding, and slashes', () => {
    const upper = normalizeWorkspaceUri('file:///C:/Users/Dev/Repo/');
    const encoded = normalizeWorkspaceUri('file:///c%3A/Users/Dev/Repo///');
    const slashed = normalizeWorkspaceUri('file:///C%3A\\Users\\Dev\\Repo\\');

    expect(upper).toBe('file:///c:/Users/Dev/Repo');
    expect(encoded).toBe('file:///c:/Users/Dev/Repo');
    expect(slashed).toBe('file:///c:/Users/Dev/Repo');
    expect(normalizeWorkspaceUri('C:\\Code\\App\\')).toBe('c:/Code/App');
    expect(normalizeWorkspaceUri('file:///C:/bad%ZZ/path/')).toBe('file:///c:/bad%ZZ/path');
    expect(workspaceBasename(upper)).toBe('Repo');
    expect(workspaceBasename('')).toBe('');
  });

  test('loadProjectRegistry returns empty map when directory is missing', () => {
    const registry = loadProjectRegistry(join(makeTempDir('sa-missing-'), 'nope'));
    expect(registry.size).toBe(0);
    expect(createOutsideProjectRecord()).toMatchObject({
      id: OUTSIDE_PROJECT_ID,
      name: 'Outside project',
      source: 'outside',
    });
  });

  test('loadProjectRegistry parses folderUri, gitFolder, environments, isWorkspaceOnly, and sidecar', () => {
    const dir = makeTempDir('sa-projects-');
    writeFileSync(
      join(dir, 'proj-alpha.json'),
      JSON.stringify({
        id: 'alpha-id',
        name: 'Alpha App',
        projectResources: {
          resources: [
            { folderUri: 'file:///C%3A/Users/Dev/alpha/' },
            { gitFolder: { folderUri: 'file:///C:/Users/Dev/alpha-git' } },
          ],
        },
        environments: {
          environments: [
            {
              name: 'feat_worktree',
              resources: {
                resources: [{ folderUri: 'file:///C:/worktrees/alpha/feat_worktree/' }],
              },
            },
            {
              name: 'flat_env',
              resources: [{ folderUri: 'file:///c%3A/worktrees/alpha/flat_env' }],
            },
          ],
        },
        isWorkspaceOnly: true,
        sidecar: { port: 8080 },
      }),
    );
    writeFileSync(join(dir, 'bad.json'), '{not json');
    writeFileSync(join(dir, 'ignore.txt'), 'nope');

    const registry = loadProjectRegistry(dir);
    expect(registry.size).toBe(1);

    const alpha = registry.get('alpha-id');
    expect(alpha).toBeDefined();
    expect(alpha?.workspaceUris).toEqual([
      'file:///c:/Users/Dev/alpha',
      'file:///c:/Users/Dev/alpha-git',
    ]);
    expect(alpha?.environments).toEqual([
      { name: 'feat_worktree', folderUri: 'file:///c:/worktrees/alpha/feat_worktree' },
      { name: 'flat_env', folderUri: 'file:///c:/worktrees/alpha/flat_env' },
    ]);
    expect(alpha?.isWorkspaceOnly).toBe(true);
    expect(alpha?.hasSidecar).toBe(true);

    expect(
      resolveProjectForSession({
        projectId: OUTSIDE_PROJECT_ID,
        workspaceUris: [],
        registry,
      }),
    ).toEqual({
      projectId: OUTSIDE_PROJECT_ID,
      projectName: 'Outside project',
      source: 'outside',
      normalizedWorkspace: null,
      environmentName: null,
    });

    expect(
      resolveProjectForSession({
        projectId: null,
        workspaceUris: [],
        registry,
      }).projectId,
    ).toBe(OUTSIDE_PROJECT_ID);

    expect(
      resolveProjectForSession({
        projectId: DEFAULT_CLI_PROJECT_ID,
        workspaceUris: ['file:///c:/worktrees/alpha/feat_worktree'],
        registry,
      }),
    ).toEqual({
      projectId: 'alpha-id',
      projectName: 'Alpha App',
      source: 'registry',
      normalizedWorkspace: 'file:///c:/worktrees/alpha/feat_worktree',
      environmentName: 'feat_worktree',
    });

    expect(
      resolveProjectForSession({
        projectId: DEFAULT_CLI_PROJECT_ID,
        workspaceUris: ['file:///C%3A/Users/Dev/alpha-git/'],
        registry,
      }),
    ).toEqual({
      projectId: 'alpha-id',
      projectName: 'Alpha App',
      source: 'registry',
      normalizedWorkspace: 'file:///c:/Users/Dev/alpha-git',
      environmentName: null,
    });

    expect(
      resolveProjectForSession({
        projectId: DEFAULT_CLI_PROJECT_ID,
        workspaceUris: ['file:///C:/Users/Dev/scratch-cli/'],
        registry,
      }),
    ).toEqual({
      projectId: 'cli-ws:scratch-cli',
      projectName: 'scratch-cli',
      source: 'cli_workspace',
      normalizedWorkspace: 'file:///c:/Users/Dev/scratch-cli',
      environmentName: null,
    });

    expect(
      resolveProjectForSession({
        projectId: 'alpha-id',
        workspaceUris: ['file:///C%3A/worktrees/alpha/flat_env/'],
        registry,
      }),
    ).toEqual({
      projectId: 'alpha-id',
      projectName: 'Alpha App',
      source: 'registry',
      normalizedWorkspace: 'file:///c:/worktrees/alpha/flat_env',
      environmentName: 'flat_env',
    });

    expect(
      resolveProjectForSession({
        projectId: 'missing-proj',
        workspaceUris: [],
        registry,
      }),
    ).toEqual({
      projectId: 'missing-proj',
      projectName: 'missing-proj',
      source: 'unknown',
      normalizedWorkspace: null,
      environmentName: null,
    });
  });
});

describe('annotations', () => {
  test('loadAnnotations handles missing directory gracefully', () => {
    const res = loadAnnotations(join(makeTempDir('sa-ann-missing-'), 'absent'));
    expect(res.byConversation.size).toBe(0);
    expect(res.sideQuestionParent.size).toBe(0);
  });

  test('loadAnnotations parses compact pbtxt titles, timestamps, escapes, and side questions', () => {
    const dir = makeTempDir('sa-ann-');
    writeFileSync(
      join(dir, 'parent-1.pbtxt'),
      'title:"Caf\\303\\251 \\"Main\\""  last_user_view_time:{seconds:1797717531  nanos:708000000} side_question_cascade_ids:"sq-1" side_question_titles:{key:"sq-1" value:"Quick check"} side_question_titles:{key:"sq-2" value:"Title only"}',
    );
    writeFileSync(
      join(dir, 'parent-2.pbtxt'),
      'title: "ISO time"\nlast_user_view_time: "2026-12-20T10:20:30.000Z"\n',
    );
    writeFileSync(join(dir, 'notes.txt'), 'skip me');

    const loaded = loadAnnotations(dir);
    expect(loaded.byConversation.size).toBe(2);

    const p1 = loaded.byConversation.get('parent-1');
    expect(p1?.title).toBe('Café "Main"');
    expect(p1?.lastUserViewAt).toBe(new Date(1797717531 * 1000 + 708).toISOString());
    expect(p1?.sideQuestions).toEqual([
      {
        id: asConversationId('sq-1'),
        parentId: asConversationId('parent-1'),
        title: 'Quick check',
      },
      {
        id: asConversationId('sq-2'),
        parentId: asConversationId('parent-1'),
        title: 'Title only',
      },
    ]);

    expect(loaded.sideQuestionParent.get('sq-1')).toEqual({
      parentId: asConversationId('parent-1'),
      title: 'Quick check',
    });
    expect(loaded.byConversation.get('parent-2')?.lastUserViewAt).toBe('2026-12-20T10:20:30.000Z');
  });
});

describe('subagents and messages', () => {
  test('parses subagent descriptors and states and strips message content/renderDetails', () => {
    const brain = makeTempDir('sa-brain-');
    const subDir = join(brain, '.system_generated', 'subagents');
    const msgDir = join(brain, '.system_generated', 'messages');
    mkdirSync(subDir, { recursive: true });
    mkdirSync(msgDir, { recursive: true });

    writeFileSync(
      join(subDir, 'sub-1.json'),
      JSON.stringify({
        conversationId: 'sub-1',
        spawnStepIndex: 42,
        state: 'SUBAGENT_STATE_ALIVE',
        subagentDescriptor: { typeName: 'poteto-agent', role: 'Parser Builder' },
      }),
    );
    writeFileSync(
      join(subDir, 'sub-2.json'),
      JSON.stringify({
        state: 'SUBAGENT_STATE_KILLED',
        role: 'Scout',
        typeName: 'browser',
      }),
    );

    writeFileSync(
      join(msgDir, 'msg-1.json'),
      JSON.stringify({
        id: 'msg-1',
        sender: 'parent/task-9',
        recipient: 'parent',
        priority: 'MESSAGE_PRIORITY_HIGH',
        timestamp: '2026-12-27T08:00:00Z',
        content: 'TOP SECRET MESSAGE BODY',
        renderDetails: { html: '<b>never keep</b>' },
        sourceMetadata: {
          tool: {
            toolCall: {
              name: 'run_command',
              argumentsJson: '{"secret":"do not retain"}',
            },
          },
        },
      }),
    );
    writeFileSync(join(msgDir, 'readme.txt'), 'not json');
    writeFileSync(join(msgDir, 'corrupt.json'), '{broken');

    const convId = asConversationId('parent');
    expect(loadSubagentsForSession(brain).sort((a, b) => a.conversationId.localeCompare(b.conversationId))).toEqual([
      {
        conversationId: asConversationId('sub-1'),
        role: 'Parser Builder',
        typeName: 'poteto-agent',
        state: 'alive',
        spawnStepIndex: 42,
      },
      {
        conversationId: asConversationId('sub-2'),
        role: 'Scout',
        typeName: 'browser',
        state: 'killed',
        spawnStepIndex: null,
      },
    ]);

    const messages = loadAgentMessagesForSession(brain, convId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toEqual({
      id: 'msg-1',
      conversationId: convId,
      sender: 'parent/task-9',
      recipient: 'parent',
      priority: 'MESSAGE_PRIORITY_HIGH',
      sourceTool: 'run_command',
      createdAt: '2026-12-27T08:00:00Z',
    });
    const keys = Object.keys(messages[0]!);
    expect(keys).not.toContain('content');
    expect(keys).not.toContain('renderDetails');
    expect(keys).not.toContain('sourceMetadata');
    expect(JSON.stringify(messages[0])).not.toContain('TOP SECRET');
    expect(JSON.stringify(messages[0])).not.toContain('do not retain');
  });
});

describe('daemon', () => {
  test('enforces strict allowlist excluding csrfToken and records crash logs', () => {
    const daemonPath = makeTempDir('sa-daemon-');
    const crashesPath = makeTempDir('sa-crashes-');

    writeFileSync(
      join(daemonPath, 'hub_49162.json'),
      JSON.stringify({
        csrfToken: 'super-secret-csrf-token-value',
        httpPort: 49162,
        httpsPort: 49163,
        lsVersion: '2.43.1',
        pid: 3116,
      }),
    );
    writeFileSync(join(daemonPath, 'other.json'), JSON.stringify({ lsVersion: '9.9.9' }));
    writeFileSync(join(crashesPath, 'crash_26144_abc.log'), 'stack trace body');
    writeFileSync(join(crashesPath, 'notes.log'), 'ignored');

    const records = loadDaemonVersions(daemonPath, crashesPath);
    expect(records).toHaveLength(2);

    const hub = records.find((r) => r.sourceKind === 'hub');
    expect(hub).toBeDefined();
    expect(hub?.id).toBe('hub_49162.json');
    expect(hub?.version).toBe('2.43.1');
    expect(hub?.pid).toBe(3116);
    expect(Object.keys(hub!)).not.toContain('csrfToken');
    expect(Object.keys(hub!)).not.toContain('httpPort');
    expect(JSON.stringify(records)).not.toContain('super-secret-csrf-token-value');

    const crash = records.find((r) => r.sourceKind === 'crash');
    expect(crash).toMatchObject({
      id: 'crash_26144_abc.log',
      version: 'crash',
      pid: 26144,
      sourceKind: 'crash',
    });
    expect(Date.parse(crash!.observedAt)).not.toBeNaN();
  });

  test('returns empty list when directories do not exist', () => {
    const base = makeTempDir('sa-daemon-missing-');
    expect(loadDaemonVersions(join(base, 'd'), join(base, 'c'))).toEqual([]);
  });
});

describe('artifacts and readFullTurn', () => {
  test('reads artifact metadata only and counts system subdirectories', () => {
    const brain = makeTempDir('sa-artifacts-');
    mkdirSync(join(brain, '.system_generated', 'tasks'), { recursive: true });
    mkdirSync(join(brain, '.system_generated', 'steps', '12'), { recursive: true });
    mkdirSync(join(brain, '.system_generated', 'steps', '15'), { recursive: true });
    mkdirSync(join(brain, '.system_generated', 'logs'), { recursive: true });
    mkdirSync(join(brain, '.user_uploaded'), { recursive: true });

    writeFileSync(join(brain, 'plan.md'), '# Plan');
    writeFileSync(
      join(brain, 'plan.md.metadata.json'),
      JSON.stringify({ summary: 'Implementation plan', userFacing: true }),
    );
    writeFileSync(join(brain, 'demo.mp4'), 'video-bytes');
    writeFileSync(join(brain, 'shot.png'), 'img');
    writeFileSync(join(brain, 'data.json'), '{}');
    writeFileSync(join(brain, 'notes.txt'), 'plain');
    writeFileSync(join(brain, '.system_generated', 'tasks', 'task-2.log'), 'log2');
    writeFileSync(join(brain, '.system_generated', 'tasks', 'task-1.log'), 'log1');
    writeFileSync(join(brain, '.user_uploaded', 'upload.png'), 'u');
    writeFileSync(join(brain, '.system_generated', 'logs', 'transcript_full.jsonl'), '');

    const info = loadSessionArtifactsInfo(brain);
    expect(info.taskLogCount).toBe(2);
    expect(info.taskLogs).toEqual(['task-1.log', 'task-2.log']);
    expect(info.stepOutputCount).toBe(2);
    expect(info.uploadedFileCount).toBe(1);
    expect(info.hasFullTranscript).toBe(true);
    expect(info.artifacts).toEqual([
      { name: 'data.json', kind: 'json', sizeBytes: 2, summary: null, userFacing: false },
      { name: 'demo.mp4', kind: 'mp4', sizeBytes: 11, summary: null, userFacing: false },
      { name: 'notes.txt', kind: 'other', sizeBytes: 5, summary: null, userFacing: false },
      {
        name: 'plan.md',
        kind: 'md',
        sizeBytes: 6,
        summary: 'Implementation plan',
        userFacing: true,
      },
      { name: 'shot.png', kind: 'image', sizeBytes: 3, summary: null, userFacing: false },
    ]);
  });

  test('readFullTurn streams multi-chunk lines, prefers transcript_full, and falls back to transcript', () => {
    const brain = makeTempDir('sa-turn-');
    const logs = join(brain, '.system_generated', 'logs');
    mkdirSync(logs, { recursive: true });
    const convId = asConversationId('sess-turn');

    const bigPayload = 'é'.repeat(40_000);
    writeFileSync(
      join(logs, 'transcript_full.jsonl'),
      [
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', text: 'first' }),
        JSON.stringify({ step_index: 2, type: 'TOOL_RESULT', text: bigPayload }),
      ].join('\n') + '\n',
    );
    writeFileSync(
      join(logs, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 2, type: 'TOOL_RESULT', text: 'truncated' }),
        JSON.stringify({ step_index: 9, type: 'USER_INPUT', text: 'fallback only' }),
      ].join('\n'),
    );

    const full = readFullTurn(brain, convId, 2);
    expect(full.found).toBe(true);
    expect(full.source).toBe('transcript_full');
    expect(full.raw?.text).toBe(bigPayload);

    const fallback = readFullTurn(brain, convId, 9);
    expect(fallback).toEqual({
      conversationId: convId,
      stepIndex: 9,
      found: true,
      source: 'transcript',
      raw: { step_index: 9, type: 'USER_INPUT', text: 'fallback only' },
    });

    const missing = readFullTurn(brain, convId, 999);
    expect(missing).toEqual({
      conversationId: convId,
      stepIndex: 999,
      found: false,
      source: 'none',
      raw: null,
    });
  });
});

describe('chapters', () => {
  test('decodes protobuf chapter entries with optional startStep and timestamp', () => {
    const dir = makeTempDir('sa-chapters-');
    const convId = asConversationId('conv-1');
    const payload = new Uint8Array([
      ...encodeChapter({ endStep: 120, title: 'Setup project', includeTimestamp: true }),
      ...encodeChapter({
        startStep: 120,
        endStep: 250,
        title: 'Build parsers',
        includeTimestamp: true,
      }),
    ]);
    writeFileSync(join(dir, `${convId}.pb`), payload);

    expect(loadSessionChapters(dir, convId)).toEqual([
      { title: 'Setup project', startStep: null, endStep: 120 },
      { title: 'Build parsers', startStep: 120, endStep: 250 },
    ]);
  });

  test('degrades cleanly to [] on missing file, truncated bytes, bad wire types, and control chars', () => {
    const dir = makeTempDir('sa-chapters-bad-');
    expect(loadSessionChapters(dir, asConversationId('missing'))).toEqual([]);
    expect(decodeChapterTitlesBuffer(new Uint8Array([0x0a, 0x10, 0x01]))).toEqual([]);
    expect(decodeChapterTitlesBuffer(new Uint8Array([0x0b, 0x01]))).toEqual([]);
    expect(decodeChapterTitlesBuffer(new Uint8Array([0x00]))).toEqual([]);
    expect(
      decodeChapterTitlesBuffer(
        new Uint8Array(encodeChapter({ startStep: 1, endStep: 2, title: 'bad\x00title' })),
      ),
    ).toEqual([]);
  });
});
