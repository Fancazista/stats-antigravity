import type { Database } from 'bun:sqlite';
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  IDLE_GAP_THRESHOLD_MS,
  ISO_DAY_PREFIX_RE,
} from '../internal/parse.ts';
import { brainDir } from '../paths.ts';
import { parseSummarySurface, type SummaryRow } from '../sources/summaries.ts';
import { parseTranscriptRow, type TimingInputEvent } from '../sources/transcripts.ts';
import {
  asConversationId,
  type ExtractedErrorEvent,
  type ExtractedToolCall,
  type SessionSurface,
  type TurnEvent,
} from '../types.ts';

const HEAD_HASH_BYTES = 256;
const FULL_HASH_MAX_BYTES = 1_048_576;
const NEWLINE_BYTE = 0x0a;
const STREAM_CHUNK_BYTES = 64 * 1024;

export interface DiscoveredTranscript {
  conversationId: string;
  appDataDir: string;
  transcriptPath: string;
  sessionBrainDir: string;
  origin: 'app' | 'cli';
  mtimeMs: number;
  fileSize: number;
}

export interface IndexedTimingEvent extends TimingInputEvent {
  byteOffset: number;
}

export interface TranscriptSliceResult {
  turns: Array<{ byteOffset: number; event: TurnEvent }>;
  toolCalls: Array<{ byteOffset: number; call: ExtractedToolCall }>;
  errors: Array<{ byteOffset: number; error: ExtractedErrorEvent }>;
  timingEvents: IndexedTimingEvent[];
  truncatedDelta: number;
  nextOffset: number;
  headHash: string;
}

export function readHeadHash(fd: number, fileSize: number): string {
  if (fileSize <= 0) return '0';
  if (fileSize <= FULL_HASH_MAX_BYTES) {
    const buf = Buffer.allocUnsafe(fileSize);
    let totalRead = 0;
    while (totalRead < fileSize) {
      const n = readSync(fd, buf, totalRead, fileSize - totalRead, totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    return `f:${Bun.hash(buf.subarray(0, totalRead)).toString(16)}`;
  }
  const len = Math.min(HEAD_HASH_BYTES, fileSize);
  const buf = Buffer.allocUnsafe(len);
  const bytesRead = readSync(fd, buf, 0, len, 0);
  return `h:${fileSize}:${Bun.hash(buf.subarray(0, bytesRead)).toString(16)}`;
}

function isCompleteJsonObject(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

export function readTimingPrefix(filePath: string, endOffset: number): IndexedTimingEvent[] {
  if (endOffset <= 0) return [];
  const events: IndexedTimingEvent[] = [];
  const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
  let carry: Buffer[] = [];
  let pos = 0;
  let lineStartOffset = 0;

  const processLine = (bytes: Buffer, byteOffset: number): void => {
    const line = bytes.toString('utf8');
    if (!line.includes('"created_at"')) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const obj = parsed as Record<string, unknown>;
    const rawCreated = typeof obj.created_at === 'string' ? obj.created_at.trim() : '';
    if (!rawCreated || !ISO_DAY_PREFIX_RE.test(rawCreated)) return;
    const rawType = typeof obj.type === 'string' ? obj.type.trim() : '';
    events.push({
      byteOffset,
      createdAt: rawCreated,
      isUserInput: rawType === 'USER_INPUT',
      isPlanner: rawType === 'PLANNER_RESPONSE',
    });
  };

  const fd = openSync(filePath, 'r');
  try {
    while (pos < endOffset) {
      const chunkStartOffset = pos;
      const toRead = Math.min(chunk.length, endOffset - pos);
      const n = readSync(fd, chunk, 0, toRead, pos);
      if (n <= 0) break;
      pos += n;

      let start = 0;
      for (let i = 0; i < n; i += 1) {
        if (chunk[i] !== NEWLINE_BYTE) continue;
        const part = chunk.subarray(start, i);
        const lineBytes =
          carry.length > 0 ? Buffer.concat([...carry, Buffer.from(part)]) : part;
        const offset = lineStartOffset;
        carry = [];
        start = i + 1;
        lineStartOffset = chunkStartOffset + i + 1;
        processLine(lineBytes, offset);
      }
      if (start < n) {
        carry.push(Buffer.from(chunk.subarray(start, n)));
      }
    }
    if (carry.length > 0) {
      processLine(Buffer.concat(carry), lineStartOffset);
    }
  } finally {
    closeSync(fd);
  }
  return events;
}

export function readTranscriptSlice(
  filePath: string,
  conversationId: string,
  startOffset: number,
  fileSize: number,
): TranscriptSliceResult {
  const fd = openSync(filePath, 'r');
  try {
    const headHash = readHeadHash(fd, fileSize);
    const len = fileSize - startOffset;
    if (len <= 0) {
      return {
        turns: [],
        toolCalls: [],
        errors: [],
        timingEvents: [],
        truncatedDelta: 0,
        nextOffset: startOffset,
        headHash,
      };
    }

    const buf = Buffer.allocUnsafe(len);
    let totalRead = 0;
    while (totalRead < len) {
      const n = readSync(fd, buf, totalRead, len - totalRead, startOffset + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }

    const slice = buf.subarray(0, totalRead);
    const convId = asConversationId(conversationId);
    const turns: Array<{ byteOffset: number; event: TurnEvent }> = [];
    const toolCalls: Array<{ byteOffset: number; call: ExtractedToolCall }> = [];
    const errors: Array<{ byteOffset: number; error: ExtractedErrorEvent }> = [];
    const timingEvents: IndexedTimingEvent[] = [];
    let truncatedDelta = 0;
    let cursor = 0;

    const handleParsed = (byteOffset: number, line: string): void => {
      const parsed = parseTranscriptRow(line, convId);
      if (!parsed) return;
      truncatedDelta += parsed.truncatedCount;
      if (parsed.createdAt) {
        timingEvents.push({
          byteOffset,
          createdAt: parsed.createdAt,
          isUserInput: parsed.isUserInput,
          isPlanner: parsed.rawType === 'PLANNER_RESPONSE',
        });
      }
      if (parsed.turn) {
        turns.push({ byteOffset, event: parsed.turn });
      }
      for (const call of parsed.toolCalls) {
        toolCalls.push({ byteOffset, call });
      }
      for (const error of parsed.errors) {
        errors.push({ byteOffset, error });
      }
    };

    while (cursor < slice.length) {
      const nlIdx = slice.indexOf(NEWLINE_BYTE, cursor);
      if (nlIdx === -1) {
        const trailing = slice.subarray(cursor).toString('utf8');
        if (isCompleteJsonObject(trailing)) {
          handleParsed(startOffset + cursor, trailing);
          cursor = slice.length;
        }
        break;
      }

      const line = slice.subarray(cursor, nlIdx).toString('utf8');
      handleParsed(startOffset + cursor, line);
      cursor = nlIdx + 1;
    }

    return {
      turns,
      toolCalls,
      errors,
      timingEvents,
      truncatedDelta,
      nextOffset: startOffset + cursor,
      headHash,
    };
  } finally {
    closeSync(fd);
  }
}

export function computeLatenciesByOffset(events: IndexedTimingEvent[]): Map<number, number | null> {
  const dated: Array<{ ts: number; byteOffset: number }> = [];
  for (const ev of events) {
    const ts = Date.parse(ev.createdAt);
    if (Number.isFinite(ts)) {
      dated.push({ ts, byteOffset: ev.byteOffset });
    }
  }
  dated.sort((a, b) => a.ts - b.ts || a.byteOffset - b.byteOffset);

  const latencies = new Map<number, number | null>();
  for (let i = 1; i < dated.length; i += 1) {
    const curr = dated[i];
    const prev = dated[i - 1];
    if (!curr || !prev || curr.byteOffset < 0) continue;
    const delta = curr.ts - prev.ts;
    latencies.set(curr.byteOffset, delta >= 0 && delta <= IDLE_GAP_THRESHOLD_MS ? delta : null);
  }
  return latencies;
}

export function discoverTranscriptsFromDir(
  appDataDir: string,
  origin: 'app' | 'cli',
  target: Map<string, DiscoveredTranscript>,
): void {
  const brainPath = brainDir(appDataDir);
  if (!existsSync(brainPath)) return;

  let entries;
  try {
    entries = readdirSync(brainPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sessionBrainDir = join(brainPath, entry.name);
    const transcriptPath = join(sessionBrainDir, '.system_generated', 'logs', 'transcript.jsonl');
    let stat;
    try {
      stat = statSync(transcriptPath);
    } catch {
      continue;
    }
    const candidate: DiscoveredTranscript = {
      conversationId: entry.name,
      appDataDir,
      transcriptPath,
      sessionBrainDir,
      origin,
      mtimeMs: Math.floor(stat.mtimeMs),
      fileSize: stat.size,
    };
    const existing = target.get(entry.name);
    if (
      !existing ||
      candidate.mtimeMs > existing.mtimeMs ||
      (candidate.mtimeMs === existing.mtimeMs && candidate.fileSize > existing.fileSize)
    ) {
      target.set(entry.name, candidate);
    }
  }
}

export function resolveSurface(
  meta: SummaryRow | undefined,
  origin: 'app' | 'cli',
): SessionSurface {
  if (!meta) return origin === 'cli' ? 'cli' : 'unknown';
  if (meta.source === '') return origin === 'cli' ? 'cli' : 'app';
  return parseSummarySurface(meta.source);
}

export function collectMediaTypesJson(
  stmt: ReturnType<Database['prepare']>,
  conversationId: string,
): string {
  const rows = stmt.all(conversationId) as Array<{ media_types_json: string }>;
  const set = new Set<string>();
  for (const row of rows) {
    if (row.media_types_json === '[]') continue;
    try {
      const parsed: unknown = JSON.parse(row.media_types_json);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) set.add(item);
        }
      }
    } catch {
    }
  }
  return JSON.stringify([...set].sort());
}
