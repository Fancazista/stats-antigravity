import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import type { ConversationId, FullTurnResult, SessionArtifactInfo } from '../types.ts';

export interface SessionArtifactsInfo {
  artifacts: SessionArtifactInfo[];
  taskLogCount: number;
  taskLogs: string[];
  stepOutputCount: number;
  uploadedFileCount: number;
  hasFullTranscript: boolean;
}

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.bmp',
  '.heic',
  '.heif',
]);

const METADATA_SUFFIX = '.metadata.json';
const STREAM_CHUNK_BYTES = 64 * 1024;
const NEWLINE_BYTE = 0x0a;
const CARRIAGE_RETURN_BYTE = 0x0d;

function classifyArtifactKind(filename: string): SessionArtifactInfo['kind'] {
  const ext = extname(filename).toLowerCase();
  if (ext === '.md') return 'md';
  if (ext === '.mp4') return 'mp4';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (ext === '.json') return 'json';
  return 'other';
}

function readArtifactMetadata(
  metaPath: string,
): { summary: string | null; userFacing: boolean } {
  try {
    const parsed: unknown = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { summary: null, userFacing: false };
    }
    const obj = parsed as Record<string, unknown>;
    return {
      summary: typeof obj.summary === 'string' && obj.summary.length > 0 ? obj.summary : null,
      userFacing: obj.userFacing === true,
    };
  } catch {
    return { summary: null, userFacing: false };
  }
}

function listDirNames(dirPath: string): string[] {
  try {
    return readdirSync(dirPath);
  } catch {
    return [];
  }
}

export function loadSessionArtifactsInfo(sessionBrainDir: string): SessionArtifactsInfo {
  const artifacts: SessionArtifactInfo[] = [];

  try {
    const entries = readdirSync(sessionBrainDir, { withFileTypes: true });
    const entryNames = new Set(entries.map((entry) => entry.name));

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.endsWith(METADATA_SUFFIX)) continue;

      let sizeBytes: number;
      try {
        sizeBytes = statSync(join(sessionBrainDir, entry.name)).size;
      } catch {
        continue;
      }

      const metaName = `${entry.name}${METADATA_SUFFIX}`;
      const meta = entryNames.has(metaName)
        ? readArtifactMetadata(join(sessionBrainDir, metaName))
        : { summary: null, userFacing: false };

      artifacts.push({
        name: entry.name,
        kind: classifyArtifactKind(entry.name),
        sizeBytes,
        summary: meta.summary,
        userFacing: meta.userFacing,
      });
    }
  } catch {
  }

  artifacts.sort((a, b) => a.name.localeCompare(b.name));

  const systemDir = join(sessionBrainDir, '.system_generated');
  const taskLogs = listDirNames(join(systemDir, 'tasks')).sort();
  const stepOutputCount = listDirNames(join(systemDir, 'steps')).length;
  const uploadedFileCount = listDirNames(join(sessionBrainDir, '.user_uploaded')).length;
  const hasFullTranscript = existsSync(join(systemDir, 'logs', 'transcript_full.jsonl'));

  return {
    artifacts,
    taskLogCount: taskLogs.length,
    taskLogs,
    stepOutputCount,
    uploadedFileCount,
    hasFullTranscript,
  };
}

function parseMatchingTurnLine(
  lineBytes: Buffer,
  stepIndex: number,
): Record<string, unknown> | null {
  let end = lineBytes.length;
  if (end > 0 && lineBytes[end - 1] === CARRIAGE_RETURN_BYTE) {
    end--;
  }
  if (end === 0) return null;

  const line = lineBytes.subarray(0, end).toString('utf8');
  if (!line.includes('"step_index"')) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  return obj.step_index === stepIndex ? obj : null;
}

function findTurnInJsonl(
  filePath: string,
  stepIndex: number,
): Record<string, unknown> | null {
  let fd: number;
  try {
    fd = openSync(filePath, 'r');
  } catch {
    return null;
  }

  const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
  let carry: Buffer[] = [];

  try {
    while (true) {
      const bytesRead = readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;

      let start = 0;
      for (let i = 0; i < bytesRead; i++) {
        if (chunk[i] !== NEWLINE_BYTE) continue;
        const part = chunk.subarray(start, i);
        const lineBytes =
          carry.length > 0 ? Buffer.concat([...carry, Buffer.from(part)]) : part;
        carry = [];
        start = i + 1;

        const match = parseMatchingTurnLine(lineBytes, stepIndex);
        if (match) return match;
      }

      if (start < bytesRead) {
        carry.push(Buffer.from(chunk.subarray(start, bytesRead)));
      }
    }

    if (carry.length > 0) {
      return parseMatchingTurnLine(Buffer.concat(carry), stepIndex);
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

export function readFullTurn(
  sessionBrainDir: string,
  conversationId: ConversationId,
  stepIndex: number,
): FullTurnResult {
  const logsDir = join(sessionBrainDir, '.system_generated', 'logs');
  const fullPath = join(logsDir, 'transcript_full.jsonl');

  if (existsSync(fullPath)) {
    const raw = findTurnInJsonl(fullPath, stepIndex);
    if (raw) {
      return {
        conversationId,
        stepIndex,
        found: true,
        source: 'transcript_full',
        raw,
      };
    }
  }

  const fallbackPath = join(logsDir, 'transcript.jsonl');
  if (existsSync(fallbackPath)) {
    const raw = findTurnInJsonl(fallbackPath, stepIndex);
    if (raw) {
      return {
        conversationId,
        stepIndex,
        found: true,
        source: 'transcript',
        raw,
      };
    }
  }

  return {
    conversationId,
    stepIndex,
    found: false,
    source: 'none',
    raw: null,
  };
}
