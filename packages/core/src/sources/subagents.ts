import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asNonEmptyString, isRecord } from '../internal/parse.ts';
import { asConversationId, type ConversationId } from '../types.ts';

export interface SubagentMeta {
  conversationId: ConversationId;
  role: string | null;
  typeName: string | null;
  state: 'alive' | 'killed' | null;
  spawnStepIndex: number | null;
}

export interface AgentMessageRecord {
  id: string;
  conversationId: ConversationId;
  sender: string;
  recipient: string;
  priority: string | null;
  sourceTool: string | null;
  createdAt: string;
}

function parseSubagentState(value: unknown): SubagentMeta['state'] {
  if (typeof value !== 'string') return null;
  const normalized = value.toUpperCase();
  if (normalized === 'ALIVE' || normalized === 'SUBAGENT_STATE_ALIVE') return 'alive';
  if (normalized === 'KILLED' || normalized === 'SUBAGENT_STATE_KILLED') return 'killed';
  return null;
}

function parseStepIndex(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export function loadSubagentsForSession(sessionBrainDir: string): SubagentMeta[] {
  const dir = join(sessionBrainDir, '.system_generated', 'subagents');
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }

  const results: SubagentMeta[] = [];
  for (const filename of entries) {
    if (!filename.endsWith('.json')) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, filename), 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    const fallbackId = filename.slice(0, -'.json'.length);
    const id = asNonEmptyString(parsed.conversationId) ?? fallbackId;
    const descriptor = isRecord(parsed.subagentDescriptor) ? parsed.subagentDescriptor : null;

    results.push({
      conversationId: asConversationId(id),
      role: asNonEmptyString(descriptor?.role) ?? asNonEmptyString(parsed.role),
      typeName: asNonEmptyString(descriptor?.typeName) ?? asNonEmptyString(parsed.typeName),
      state: parseSubagentState(parsed.state),
      spawnStepIndex: parseStepIndex(parsed.spawnStepIndex),
    });
  }

  return results;
}

function extractSourceTool(sourceMetadata: unknown): string | null {
  if (!isRecord(sourceMetadata)) return null;
  const tool = isRecord(sourceMetadata.tool) ? sourceMetadata.tool : null;
  const toolCall = tool && isRecord(tool.toolCall) ? tool.toolCall : null;
  return asNonEmptyString(toolCall?.name) ?? asNonEmptyString(tool?.name);
}

export function loadAgentMessagesForSession(
  sessionBrainDir: string,
  conversationId: ConversationId,
): AgentMessageRecord[] {
  const dir = join(sessionBrainDir, '.system_generated', 'messages');
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }

  const results: AgentMessageRecord[] = [];
  for (const filename of entries) {
    if (!filename.endsWith('.json')) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, filename), 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    const sender = asNonEmptyString(parsed.sender);
    const recipient = asNonEmptyString(parsed.recipient);
    if (!sender || !recipient) continue;

    const id = asNonEmptyString(parsed.id) ?? filename.slice(0, -'.json'.length);
    const createdAt =
      asNonEmptyString(parsed.timestamp) ?? asNonEmptyString(parsed.createdAt) ?? '';

    results.push({
      id,
      conversationId,
      sender,
      recipient,
      priority: asNonEmptyString(parsed.priority),
      sourceTool: extractSourceTool(parsed.sourceMetadata) ?? asNonEmptyString(parsed.sourceTool),
      createdAt,
    });
  }

  return results;
}
