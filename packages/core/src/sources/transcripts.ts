import { posix } from 'node:path';
import {
  IDLE_GAP_THRESHOLD_MS,
  ISO_DAY_PREFIX_RE,
  asNonEmptyString,
  isRecord,
  toBoolean,
  toNonNegativeInt,
} from '../internal/parse.ts';
import {
  CHECKPOINT_MODEL_ID,
  UNATTRIBUTED_MODEL_ID,
  asModelId,
  type ConversationId,
  type ErrorCategory,
  type ExtractedErrorEvent,
  type ExtractedToolCall,
  type TurnEvent,
} from '../types.ts';

const EXIT_CODE_RE = /Command exited with code (-?\d+)/;
const SKILL_PATH_RE = /(?:^|[/\\])skills[/\\]([^/\\]+)[/\\]SKILL\.md$/i;
const ENV_PREFIX_RE = /^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/;
const PS_ENV_PREFIX_RE = /^\$env:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^;\s]+)\s*;\s*/i;
const CALL_OPERATOR_RE = /^[&.]\s+(?=["'A-Za-z0-9_/\\])/;
const SAFE_EXEC_RE = /^[a-z0-9._+-]{1,64}$/;
const SAFE_EXT_RE = /^\.[a-z0-9_-]{1,16}$/;
const FILE_PATH_TOOLS = new Set(['read_file', 'edit_file', 'write_file']);

export interface ParsedTranscriptRow {
  turn: TurnEvent | null;
  toolCalls: ExtractedToolCall[];
  errors: ExtractedErrorEvent[];
  createdAt: string | null;
  rawType: string | null;
  truncatedCount: number;
  isUserInput: boolean;
}

export interface TimingInputEvent {
  createdAt: string;
  isUserInput: boolean;
  isPlanner: boolean;
}

export interface SessionTiming {
  activeMs: number;
  wallMs: number;
  idleGapCount: number;
  userToPlannerLatenciesMs: number[];
  stepLatenciesMs: number[];
}

function unquoteArg(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function readFirstToken(input: string): string | null {
  const s = input.trimStart();
  if (!s) return null;
  const quote = s[0];
  if (quote === '"' || quote === "'") {
    const closeIdx = s.indexOf(quote, 1);
    if (closeIdx === -1) return s.slice(1);
    return s.slice(1, closeIdx);
  }
  const match = /^\S+/.exec(s);
  return match ? match[0] : null;
}

function extractCommandExec(rawCmd: string): string | null {
  let current = rawCmd.trim();
  if (!current) return null;

  let changed = true;
  while (changed) {
    changed = false;
    const psMatch = PS_ENV_PREFIX_RE.exec(current);
    if (psMatch) {
      current = current.slice(psMatch[0].length).trimStart();
      changed = true;
      continue;
    }
    const envMatch = ENV_PREFIX_RE.exec(current);
    if (envMatch) {
      current = current.slice(envMatch[0].length).trimStart();
      changed = true;
      continue;
    }
    const callMatch = CALL_OPERATOR_RE.exec(current);
    if (callMatch) {
      current = current.slice(callMatch[0].length).trimStart();
      changed = true;
    }
  }

  const token = readFirstToken(current);
  if (!token) return null;

  const normalized = token.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const cleaned = base.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, '');
  return SAFE_EXEC_RE.test(cleaned) ? cleaned : null;
}

function extractFileMeta(rawPath: string): { fileExt: string | null; skillName: string | null } {
  const normalized = rawPath.replace(/\\/g, '/');
  const extRaw = posix.extname(normalized).toLowerCase();
  const fileExt = SAFE_EXT_RE.test(extRaw) ? extRaw : null;
  const skillMatch = SKILL_PATH_RE.exec(rawPath);
  const skillName = skillMatch?.[1] ? skillMatch[1] : null;
  return { fileExt, skillName };
}

function extractToolCalls(
  rawToolCalls: unknown,
  conversationId: ConversationId,
  stepIndex: number,
  createdAt: string,
): { toolNames: string[]; toolCalls: ExtractedToolCall[] } {
  if (!Array.isArray(rawToolCalls)) {
    return { toolNames: [], toolCalls: [] };
  }

  const toolNames: string[] = [];
  const toolCalls: ExtractedToolCall[] = [];

  for (const item of rawToolCalls) {
    if (!isRecord(item)) continue;
    const toolName = asNonEmptyString(item.name);
    if (!toolName) continue;
    toolNames.push(toolName);

    const args = isRecord(item.args) ? item.args : {};

    let mcpServer: string | null = null;
    let mcpTool: string | null = null;
    let commandExec: string | null = null;
    let bypassSandbox = false;
    let isDaemon = false;
    let fileExt: string | null = null;
    let skillName: string | null = null;
    let subagentType: string | null = null;
    let subagentModel: string | null = null;

    if (toolName === 'call_mcp_tool') {
      mcpServer = asNonEmptyString(unquoteArg(args.ServerName));
      mcpTool = asNonEmptyString(unquoteArg(args.ToolName));
    } else if (toolName.startsWith('mcp_')) {
      const rest = toolName.slice(4);
      const sepIdx = rest.indexOf('_');
      if (sepIdx > 0 && sepIdx < rest.length - 1) {
        mcpServer = rest.slice(0, sepIdx);
        mcpTool = rest.slice(sepIdx + 1);
      }
    } else if (toolName === 'run_command') {
      const cmd = unquoteArg(args.CommandLine);
      commandExec = typeof cmd === 'string' ? extractCommandExec(cmd) : null;
      bypassSandbox = toBoolean(unquoteArg(args.BypassSandbox));
      isDaemon = toBoolean(unquoteArg(args.IsDaemon));
    } else if (FILE_PATH_TOOLS.has(toolName)) {
      const filePath = unquoteArg(args.Path);
      if (typeof filePath === 'string' && filePath.length > 0) {
        const meta = extractFileMeta(filePath);
        fileExt = meta.fileExt;
        skillName = meta.skillName;
      }
    } else if (toolName === 'invoke_subagent') {
      subagentType = asNonEmptyString(unquoteArg(args.TypeName));
      subagentModel = asNonEmptyString(unquoteArg(args.Model)) ?? 'default';
    }

    toolCalls.push({
      conversationId,
      stepIndex,
      toolName,
      mcpServer,
      mcpTool,
      commandExec,
      bypassSandbox,
      isDaemon,
      fileExt,
      skillName,
      subagentType,
      subagentModel,
      createdAt,
    });
  }

  return { toolNames, toolCalls };
}

function classifyToolError(rawError: unknown): ErrorCategory {
  const text = typeof rawError === 'string' ? rawError.toLowerCase() : '';
  if (text.includes('not found') || text.includes('enoent')) return 'tool_not_found';
  if (
    text.includes('permission') ||
    text.includes('denied') ||
    text.includes('eacces') ||
    text.includes('403')
  ) {
    return 'tool_permission';
  }
  return 'tool_other';
}

function extractErrors(
  row: Record<string, unknown>,
  conversationId: ConversationId,
  stepIndex: number,
  rawType: string | null,
  createdAt: string,
): ExtractedErrorEvent[] {
  const errors: ExtractedErrorEvent[] = [];
  const eventType = rawType ?? 'UNKNOWN';
  const status = typeof row.status === 'string' ? row.status.trim().toUpperCase() : '';
  const hasError = Boolean(row.error);

  const push = (
    category: ErrorCategory,
    exitCode: number | null = null,
    exitCodeSource: ExtractedErrorEvent['exitCodeSource'] = null,
  ): void => {
    errors.push({
      conversationId,
      stepIndex,
      eventType,
      category,
      exitCode,
      exitCodeSource,
      createdAt,
    });
  };

  if (rawType === 'ERROR_MESSAGE') {
    push('error_message');
  } else if (rawType === 'PLANNER_RESPONSE') {
    if (hasError || status === 'ERROR') {
      push('planner');
    }
  } else if (rawType === 'GENERIC') {
    if (hasError || status === 'ERROR') {
      push(classifyToolError(row.error));
    }
    if (typeof row.exit_code === 'number' && Number.isFinite(row.exit_code)) {
      if (row.exit_code !== 0) {
        push('exit_code', row.exit_code, 'field');
      }
    } else if (typeof row.content === 'string') {
      const match = EXIT_CODE_RE.exec(row.content);
      if (match) {
        const code = Number(match[1]);
        if (Number.isFinite(code) && code !== 0) {
          push('exit_code', code, 'regex');
        }
      }
    }
  }

  if (status === 'CANCELED') {
    push('canceled');
  } else if (status === 'INVALID') {
    push('invalid');
  }

  return errors;
}

function extractMediaTypes(rawMedia: unknown): string[] {
  if (!Array.isArray(rawMedia)) return [];
  const types: string[] = [];
  for (const item of rawMedia) {
    if (!isRecord(item)) continue;
    const mime = asNonEmptyString(item.mime_type);
    if (mime) types.push(mime);
  }
  return types;
}

function utcDayFromIso(createdAt: string): string {
  const ms = Date.parse(createdAt);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : createdAt.slice(0, 10);
}

export function parseTranscriptRow(
  line: string,
  conversationId: ConversationId,
): ParsedTranscriptRow | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!isRecord(parsed)) {
    return null;
  }

  const row = parsed;
  const rawType = asNonEmptyString(row.type);
  const stepIndex = toNonNegativeInt(row.step_index);
  const rawCreatedAt = asNonEmptyString(row.created_at);
  const createdAt = rawCreatedAt && ISO_DAY_PREFIX_RE.test(rawCreatedAt) ? rawCreatedAt : null;
  const eventCreatedAt = createdAt ?? '';
  const truncatedCount = Array.isArray(row.truncated_fields) ? row.truncated_fields.length : 0;
  const isUserInput = rawType === 'USER_INPUT';

  const { toolNames, toolCalls } = extractToolCalls(
    row.tool_calls,
    conversationId,
    stepIndex,
    eventCreatedAt,
  );
  const errors = extractErrors(row, conversationId, stepIndex, rawType, eventCreatedAt);

  const tokens = {
    input: toNonNegativeInt(row.input_tokens),
    cacheRead: toNonNegativeInt(row.cache_read_tokens),
    output: toNonNegativeInt(row.output_tokens),
  };
  const hasTokens = tokens.input > 0 || tokens.cacheRead > 0 || tokens.output > 0;

  let turn: TurnEvent | null = null;
  if (createdAt !== null) {
    if (rawType === 'PLANNER_RESPONSE') {
      const modelStr = asNonEmptyString(row.model);
      const mediaTypes = extractMediaTypes(row.media);
      turn = {
        conversationId,
        stepIndex,
        eventKind: 'planner',
        createdAt,
        day: utcDayFromIso(createdAt),
        model: modelStr ? asModelId(modelStr) : UNATTRIBUTED_MODEL_ID,
        tokens,
        thinkingChars: typeof row.thinking === 'string' ? row.thinking.length : 0,
        mediaCount: mediaTypes.length,
        mediaTypes,
        latencyMs: null,
        toolNames,
        errorCount: errors.length,
        truncatedCount,
      };
    } else if (rawType === 'CHECKPOINT' && hasTokens) {
      const mediaTypes = extractMediaTypes(row.media);
      turn = {
        conversationId,
        stepIndex,
        eventKind: 'checkpoint',
        createdAt,
        day: utcDayFromIso(createdAt),
        model: CHECKPOINT_MODEL_ID,
        tokens,
        thinkingChars: typeof row.thinking === 'string' ? row.thinking.length : 0,
        mediaCount: mediaTypes.length,
        mediaTypes,
        latencyMs: null,
        toolNames,
        errorCount: errors.length,
        truncatedCount,
      };
    }
  }

  return {
    turn,
    toolCalls,
    errors,
    createdAt,
    rawType,
    truncatedCount,
    isUserInput,
  };
}

export function computeSessionTiming(
  events: TimingInputEvent[],
  idleGapThresholdMs = IDLE_GAP_THRESHOLD_MS,
): SessionTiming {
  const dated: Array<{ ts: number; idx: number; isUserInput: boolean; isPlanner: boolean }> = [];
  for (let idx = 0; idx < events.length; idx += 1) {
    const event = events[idx]!;
    const ts = Date.parse(event.createdAt);
    if (Number.isFinite(ts)) {
      dated.push({ ts, idx, isUserInput: event.isUserInput, isPlanner: event.isPlanner });
    }
  }

  if (dated.length === 0) {
    return {
      activeMs: 0,
      wallMs: 0,
      idleGapCount: 0,
      userToPlannerLatenciesMs: [],
      stepLatenciesMs: [],
    };
  }

  dated.sort((a, b) => a.ts - b.ts || a.idx - b.idx);

  let activeMs = 0;
  let idleGapCount = 0;
  const userToPlannerLatenciesMs: number[] = [];
  const stepLatenciesMs: number[] = [];
  let pendingUserTs: number | null = dated[0]!.isUserInput ? dated[0]!.ts : null;

  for (let i = 1; i < dated.length; i += 1) {
    const prev = dated[i - 1]!;
    const curr = dated[i]!;
    const delta = curr.ts - prev.ts;

    if (delta > idleGapThresholdMs) {
      idleGapCount += 1;
      pendingUserTs = null;
    } else if (delta >= 0) {
      activeMs += delta;
      stepLatenciesMs.push(delta);
    }

    if (curr.isPlanner && pendingUserTs !== null) {
      const u2p = curr.ts - pendingUserTs;
      if (u2p >= 0 && u2p <= idleGapThresholdMs) {
        userToPlannerLatenciesMs.push(u2p);
      }
      pendingUserTs = null;
    }

    if (curr.isUserInput) {
      pendingUserTs = curr.ts;
    }
  }

  return {
    activeMs,
    wallMs: Math.max(0, dated[dated.length - 1]!.ts - dated[0]!.ts),
    idleGapCount,
    userToPlannerLatenciesMs,
    stepLatenciesMs,
  };
}
