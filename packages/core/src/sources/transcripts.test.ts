import { describe, expect, test } from 'bun:test';
import {
  CHECKPOINT_MODEL_ID,
  UNATTRIBUTED_MODEL_ID,
  asConversationId,
} from '../types.ts';
import { computeSessionTiming, parseTranscriptRow } from './transcripts.ts';

const CONV_ID = asConversationId('conv-test-1');

describe('parseTranscriptRow', () => {
  test('returns null for blank, malformed, or non-object lines', () => {
    expect(parseTranscriptRow('', CONV_ID)).toBeNull();
    expect(parseTranscriptRow('   \n', CONV_ID)).toBeNull();
    expect(parseTranscriptRow('{bad json', CONV_ID)).toBeNull();
    expect(parseTranscriptRow('[1,2,3]', CONV_ID)).toBeNull();
  });

  test('maps model-less PLANNER_RESPONSE to UNATTRIBUTED_MODEL_ID and tracks metadata without raw text', () => {
    const line = JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 4,
      created_at: '2026-12-20T10:00:00Z',
      input_tokens: 1200,
      cache_read_tokens: 300,
      output_tokens: 400,
      thinking: 'secret reasoning text',
      content: 'secret assistant text',
      media: [{ mime_type: 'image/png', uri: 'file:///secret.png' }, { mime_type: 'audio/wav' }],
      truncated_fields: ['content', 'thinking'],
      tool_calls: [{ name: 'view_outline', args: {} }],
    });

    const parsed = parseTranscriptRow(line, CONV_ID);
    expect(parsed).not.toBeNull();
    expect(parsed!.rawType).toBe('PLANNER_RESPONSE');
    expect(parsed!.createdAt).toBe('2026-12-20T10:00:00Z');
    expect(parsed!.truncatedCount).toBe(2);
    expect(parsed!.isUserInput).toBe(false);
    expect(parsed!.turn).toEqual({
      conversationId: CONV_ID,
      stepIndex: 4,
      eventKind: 'planner',
      createdAt: '2026-12-20T10:00:00Z',
      day: '2026-12-20',
      model: UNATTRIBUTED_MODEL_ID,
      tokens: { input: 1200, cacheRead: 300, output: 400 },
      thinkingChars: 21,
      mediaCount: 2,
      mediaTypes: ['image/png', 'audio/wav'],
      latencyMs: null,
      toolNames: ['view_outline'],
      errorCount: 0,
      truncatedCount: 2,
    });
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('secret reasoning text');
    expect(serialized).not.toContain('secret assistant text');
    expect(serialized).not.toContain('secret.png');
  });

  test('maps CHECKPOINT with tokens to CHECKPOINT_MODEL_ID and skips zero-token checkpoints', () => {
    const withTokens = parseTranscriptRow(
      JSON.stringify({
        type: 'CHECKPOINT',
        step_index: 9,
        created_at: '2026-12-20T11:00:00Z',
        input_tokens: 50,
        cache_read_tokens: 0,
        output_tokens: 10,
        content: 'checkpoint summary',
      }),
      CONV_ID,
    );
    expect(withTokens?.turn).toMatchObject({
      eventKind: 'checkpoint',
      model: CHECKPOINT_MODEL_ID,
      tokens: { input: 50, cacheRead: 0, output: 10 },
      stepIndex: 9,
      day: '2026-12-20',
    });

    const zeroTokens = parseTranscriptRow(
      JSON.stringify({
        type: 'CHECKPOINT',
        step_index: 10,
        created_at: '2026-12-20T11:01:00Z',
        input_tokens: 0,
        cache_read_tokens: 0,
        output_tokens: 0,
      }),
      CONV_ID,
    );
    expect(zeroTokens?.turn).toBeNull();
  });

  test('unquotes JSON-encoded tool_calls[].args and strips raw commands and file paths', () => {
    const secretCmd = 'git commit -m "super secret token=xyz123"';
    const secretPath = 'C:\\Users\\Alice\\.gemini\\config\\plugins\\demo\\skills\\caveman\\SKILL.md';
    const line = JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 12,
      model: 'gemini-2.5-pro',
      created_at: '2026-12-21T08:30:00Z',
      tool_calls: [
        {
          name: 'call_mcp_tool',
          args: {
            ServerName: '"github"',
            ToolName: '"list_issues"',
            Arguments: '{"repo":"private/repo"}',
          },
        },
        {
          name: 'mcp_stitch_get_screen',
          args: {},
        },
        {
          name: 'run_command',
          args: {
            CommandLine: JSON.stringify(secretCmd),
            BypassSandbox: 'true',
            IsDaemon: 'false',
          },
        },
        {
          name: 'run_command',
          args: {
            CommandLine: JSON.stringify('FOO=1 "C:\\Program Files\\Bun\\bun.exe" test'),
            BypassSandbox: 'false',
            IsDaemon: true,
          },
        },
        {
          name: 'run_command',
          args: {
            CommandLine: JSON.stringify("& 'C:\\Tools\\Get-ChildItem' -Recurse"),
          },
        },
        {
          name: 'read_file',
          args: {
            Path: JSON.stringify(secretPath),
          },
        },
        {
          name: 'edit_file',
          args: {
            Path: JSON.stringify('/repo/src/app.TS'),
            Target: 'secret old code',
            Replacement: 'secret new code',
          },
        },
        {
          name: 'write_file',
          args: {
            Path: JSON.stringify('/repo/scripts/run.py'),
            Content: 'print("secret")',
          },
        },
        {
          name: 'invoke_subagent',
          args: {
            TypeName: '"poteto-agent"',
            Model: '"pro"',
            Prompt: 'do secret work',
          },
        },
        {
          name: 'invoke_subagent',
          args: {
            TypeName: '"browser"',
          },
        },
      ],
    });

    const parsed = parseTranscriptRow(line, CONV_ID);
    expect(parsed).not.toBeNull();
    expect(parsed!.toolCalls).toEqual([
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'call_mcp_tool',
        mcpServer: 'github',
        mcpTool: 'list_issues',
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'mcp_stitch_get_screen',
        mcpServer: 'stitch',
        mcpTool: 'get_screen',
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'run_command',
        mcpServer: null,
        mcpTool: null,
        commandExec: 'git',
        bypassSandbox: true,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'run_command',
        mcpServer: null,
        mcpTool: null,
        commandExec: 'bun',
        bypassSandbox: false,
        isDaemon: true,
        fileExt: null,
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'run_command',
        mcpServer: null,
        mcpTool: null,
        commandExec: 'get-childitem',
        bypassSandbox: false,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'read_file',
        mcpServer: null,
        mcpTool: null,
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: '.md',
        skillName: 'caveman',
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'edit_file',
        mcpServer: null,
        mcpTool: null,
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: '.ts',
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'write_file',
        mcpServer: null,
        mcpTool: null,
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: '.py',
        skillName: null,
        subagentType: null,
        subagentModel: null,
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'invoke_subagent',
        mcpServer: null,
        mcpTool: null,
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: 'poteto-agent',
        subagentModel: 'pro',
        createdAt: '2026-12-21T08:30:00Z',
      },
      {
        conversationId: CONV_ID,
        stepIndex: 12,
        toolName: 'invoke_subagent',
        mcpServer: null,
        mcpTool: null,
        commandExec: null,
        bypassSandbox: false,
        isDaemon: false,
        fileExt: null,
        skillName: null,
        subagentType: 'browser',
        subagentModel: 'default',
        createdAt: '2026-12-21T08:30:00Z',
      },
    ]);

    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('xyz123');
    expect(serialized).not.toContain('super secret');
    expect(serialized).not.toContain('Alice');
    expect(serialized).not.toContain('SKILL.md');
    expect(serialized).not.toContain('do secret work');
    expect(serialized).not.toContain('secret old code');
    expect(serialized).not.toContain('private/repo');
  });

  test('classifies all error categories and respects exit_code field over regex fallback', () => {
    const plannerErr = parseTranscriptRow(
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-21T09:00:00Z',
        status: 'ERROR',
        error: 'upstream timeout',
      }),
      CONV_ID,
    );
    expect(plannerErr?.errors).toEqual([
      {
        conversationId: CONV_ID,
        stepIndex: 1,
        eventType: 'PLANNER_RESPONSE',
        category: 'planner',
        exitCode: null,
        exitCodeSource: null,
        createdAt: '2026-12-21T09:00:00Z',
      },
    ]);
    expect(plannerErr?.turn?.errorCount).toBe(1);

    const notFound = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-21T09:00:01Z',
        status: 'ERROR',
        error: 'ENOENT: file not found',
      }),
      CONV_ID,
    );
    expect(notFound?.errors[0]?.category).toBe('tool_not_found');

    const perm = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 3,
        created_at: '2026-12-21T09:00:02Z',
        error: 'HTTP 403 permission denied',
      }),
      CONV_ID,
    );
    expect(perm?.errors[0]?.category).toBe('tool_permission');

    const other = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 4,
        created_at: '2026-12-21T09:00:03Z',
        status: 'ERROR',
        error: 'unexpected EOF',
      }),
      CONV_ID,
    );
    expect(other?.errors[0]?.category).toBe('tool_other');

    const errorMsg = parseTranscriptRow(
      JSON.stringify({
        type: 'ERROR_MESSAGE',
        step_index: 5,
        created_at: '2026-12-21T09:00:04Z',
        status: 'DONE',
        error: 'model quota exceeded',
      }),
      CONV_ID,
    );
    expect(errorMsg?.errors).toHaveLength(1);
    expect(errorMsg?.errors[0]?.category).toBe('error_message');

    const canceled = parseTranscriptRow(
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 6,
        created_at: '2026-12-21T09:00:05Z',
        status: 'CANCELED',
        input_tokens: 100,
      }),
      CONV_ID,
    );
    expect(canceled?.errors[0]?.category).toBe('canceled');
    expect(canceled?.turn).not.toBeNull();

    const invalid = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 7,
        created_at: '2026-12-21T09:00:06Z',
        status: 'INVALID',
      }),
      CONV_ID,
    );
    expect(invalid?.errors[0]?.category).toBe('invalid');

    const exitField = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 8,
        created_at: '2026-12-21T09:00:07Z',
        exit_code: 2,
        content: 'Command exited with code 99',
      }),
      CONV_ID,
    );
    expect(exitField?.errors).toEqual([
      {
        conversationId: CONV_ID,
        stepIndex: 8,
        eventType: 'GENERIC',
        category: 'exit_code',
        exitCode: 2,
        exitCodeSource: 'field',
        createdAt: '2026-12-21T09:00:07Z',
      },
    ]);

    const zeroExitField = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 9,
        created_at: '2026-12-21T09:00:08Z',
        exit_code: 0,
        content: 'output contained text: Command exited with code 1',
      }),
      CONV_ID,
    );
    expect(zeroExitField?.errors).toEqual([]);

    const exitRegex = parseTranscriptRow(
      JSON.stringify({
        type: 'GENERIC',
        step_index: 10,
        created_at: '2026-12-21T09:00:09Z',
        content: 'Command exited with code -1',
      }),
      CONV_ID,
    );
    expect(exitRegex?.errors).toEqual([
      {
        conversationId: CONV_ID,
        stepIndex: 10,
        eventType: 'GENERIC',
        category: 'exit_code',
        exitCode: -1,
        exitCodeSource: 'regex',
        createdAt: '2026-12-21T09:00:09Z',
      },
    ]);
  });

  test('marks USER_INPUT rows with isUserInput true and strips content', () => {
    const row = parseTranscriptRow(
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-21T09:00:00Z',
        content: 'private prompt text',
      }),
      CONV_ID,
    );
    expect(row?.isUserInput).toBe(true);
    expect(row?.turn).toBeNull();
    expect(JSON.stringify(row)).not.toContain('private prompt text');
  });

  test('derives UTC day from timestamps with timezone offsets and guards invalid dates', () => {
    const planner = parseTranscriptRow(
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-01-02T00:30:00+02:00',
        model: 'gemini-4-neon',
        input_tokens: 10,
        cache_read_tokens: 0,
        output_tokens: 5,
      }),
      CONV_ID,
    );
    expect(planner?.turn?.day).toBe('2026-01-01');

    const checkpoint = parseTranscriptRow(
      JSON.stringify({
        type: 'CHECKPOINT',
        step_index: 2,
        created_at: '2026-01-02T00:30:00+02:00',
        input_tokens: 10,
        cache_read_tokens: 0,
        output_tokens: 5,
      }),
      CONV_ID,
    );
    expect(checkpoint?.turn?.day).toBe('2026-01-01');

    const invalidDate = parseTranscriptRow(
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 3,
        created_at: '2026-99-99T00:00:00Z',
        model: 'gemini-4-neon',
        input_tokens: 10,
        cache_read_tokens: 0,
        output_tokens: 5,
      }),
      CONV_ID,
    );
    expect(invalidDate?.turn?.day).toBe('2026-99-99');
  });
});

describe('computeSessionTiming', () => {
  test('excludes idle gaps over threshold and computes user-to-planner and step latencies', () => {
    const timing = computeSessionTiming([
      { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: true, isPlanner: false },
      { createdAt: '2026-12-21T10:00:05.000Z', isUserInput: false, isPlanner: true },
      { createdAt: '2026-12-21T10:00:15.000Z', isUserInput: false, isPlanner: false },
      { createdAt: '2026-12-21T10:00:25.000Z', isUserInput: false, isPlanner: true },
      { createdAt: '2026-12-21T10:45:25.000Z', isUserInput: true, isPlanner: false },
      { createdAt: '2026-12-21T10:45:28.000Z', isUserInput: false, isPlanner: true },
    ]);

    expect(timing.idleGapCount).toBe(1);
    expect(timing.activeMs).toBe(28_000);
    expect(timing.wallMs).toBe(45 * 60_000 + 28_000);
    expect(timing.userToPlannerLatenciesMs).toEqual([5_000, 3_000]);
    expect(timing.stepLatenciesMs).toEqual([5_000, 10_000, 10_000, 3_000]);
  });

  test('drops pending user timestamp across idle gap and handles empty input', () => {
    expect(computeSessionTiming([])).toEqual({
      activeMs: 0,
      wallMs: 0,
      idleGapCount: 0,
      userToPlannerLatenciesMs: [],
      stepLatenciesMs: [],
    });

    const acrossGap = computeSessionTiming(
      [
        { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: true, isPlanner: false },
        { createdAt: '2026-12-21T10:05:00.000Z', isUserInput: false, isPlanner: true },
      ],
      60_000,
    );
    expect(acrossGap.idleGapCount).toBe(1);
    expect(acrossGap.activeMs).toBe(0);
    expect(acrossGap.userToPlannerLatenciesMs).toEqual([]);
    expect(acrossGap.stepLatenciesMs).toEqual([]);
  });

  test('tie-breaks equal timestamps by original array index', () => {
    const userFirst = computeSessionTiming([
      { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: true, isPlanner: false },
      { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: false, isPlanner: true },
    ]);
    expect(userFirst.userToPlannerLatenciesMs).toEqual([0]);

    const plannerFirst = computeSessionTiming([
      { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: false, isPlanner: true },
      { createdAt: '2026-12-21T10:00:00.000Z', isUserInput: true, isPlanner: false },
    ]);
    expect(plannerFirst.userToPlannerLatenciesMs).toEqual([]);
  });
});
