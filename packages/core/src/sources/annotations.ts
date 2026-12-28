import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asConversationId, type ConversationId } from '../types.ts';

export interface AnnotationInfo {
  conversationId: ConversationId;
  title: string | null;
  lastUserViewAt: string | null;
  sideQuestions: Array<{ id: ConversationId; parentId: ConversationId; title: string | null }>;
}

export interface LoadedAnnotations {
  byConversation: Map<string, AnnotationInfo>;
  sideQuestionParent: Map<string, { parentId: ConversationId; title: string | null }>;
}

const STRING_PATTERN = '"((?:\\\\.|[^"\\\\])*)"';
const TITLE_RE = new RegExp(`(?:^|\\s)title\\s*:\\s*${STRING_PATTERN}`);
const VIEW_TIME_BLOCK_RE =
  /(?:^|\s)last_user_view_time\s*:?\s*\{([^}]*)\}/;
const VIEW_TIME_ISO_RE = new RegExp(`(?:^|\\s)last_user_view_time\\s*:\\s*${STRING_PATTERN}`);
const SECONDS_RE = /(?:^|\s)seconds\s*:\s*(\d+)/;
const NANOS_RE = /(?:^|\s)nanos\s*:\s*(\d+)/;
const SIDE_ID_PATTERN = `(?:^|\\s)side_question_cascade_ids\\s*:\\s*${STRING_PATTERN}`;
const SIDE_TITLE_ENTRY_PATTERN = '(?:^|\\s)side_question_titles\\s*:?\\s*\\{([^}]*)\\}';
const MAP_KEY_RE = new RegExp(`(?:^|\\s)key\\s*:\\s*${STRING_PATTERN}`);
const MAP_VALUE_RE = new RegExp(`(?:^|\\s)value\\s*:\\s*${STRING_PATTERN}`);

function unescapePbtxtString(raw: string): string {
  const bytes: number[] = [];
  const encoder = new TextEncoder();

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch !== '\\' || i + 1 >= raw.length) {
      bytes.push(...encoder.encode(ch));
      continue;
    }

    const next = raw[i + 1]!;
    if (next === 'n') {
      bytes.push(0x0a);
      i++;
    } else if (next === 'r') {
      bytes.push(0x0d);
      i++;
    } else if (next === 't') {
      bytes.push(0x09);
      i++;
    } else if (next === '\\' || next === '"' || next === "'") {
      bytes.push(next.charCodeAt(0));
      i++;
    } else if (/[0-7]/.test(next)) {
      const octal = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0];
      if (octal) {
        bytes.push(parseInt(octal, 8) & 0xff);
        i += octal.length;
      } else {
        bytes.push(next.charCodeAt(0));
        i++;
      }
    } else {
      bytes.push(...encoder.encode(next));
      i++;
    }
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function parseLastUserViewAt(text: string): string | null {
  const blockMatch = VIEW_TIME_BLOCK_RE.exec(text);
  if (blockMatch?.[1]) {
    const body = blockMatch[1];
    const secMatch = SECONDS_RE.exec(body);
    if (secMatch?.[1]) {
      const seconds = Number(secMatch[1]);
      const nanosMatch = NANOS_RE.exec(body);
      const nanos = nanosMatch?.[1] ? Number(nanosMatch[1]) : 0;
      const ms = seconds * 1000 + Math.floor(nanos / 1_000_000);
      if (Number.isFinite(ms)) {
        const date = new Date(ms);
        if (!Number.isNaN(date.getTime())) {
          return date.toISOString();
        }
      }
    }
  }

  const isoMatch = VIEW_TIME_ISO_RE.exec(text);
  if (isoMatch?.[1]) {
    const iso = unescapePbtxtString(isoMatch[1]).trim();
    if (iso && !Number.isNaN(Date.parse(iso))) {
      return iso;
    }
  }

  return null;
}

function parsePbtxt(conversationId: ConversationId, text: string): AnnotationInfo {
  const titleMatch = TITLE_RE.exec(text);
  const title = titleMatch?.[1] !== undefined ? unescapePbtxtString(titleMatch[1]) : null;
  const lastUserViewAt = parseLastUserViewAt(text);

  const sideIds: string[] = [];
  const seenIds = new Set<string>();
  for (const idMatch of text.matchAll(new RegExp(SIDE_ID_PATTERN, 'g'))) {
    if (!idMatch[1]) continue;
    const id = unescapePbtxtString(idMatch[1]).trim();
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      sideIds.push(id);
    }
  }

  const sideTitles = new Map<string, string>();
  for (const entryMatch of text.matchAll(new RegExp(SIDE_TITLE_ENTRY_PATTERN, 'g'))) {
    const body = entryMatch[1];
    if (!body) continue;
    const keyMatch = MAP_KEY_RE.exec(body);
    const valMatch = MAP_VALUE_RE.exec(body);
    if (!keyMatch?.[1]) continue;
    const key = unescapePbtxtString(keyMatch[1]).trim();
    if (!key) continue;
    const val = valMatch?.[1] !== undefined ? unescapePbtxtString(valMatch[1]) : '';
    sideTitles.set(key, val);
    if (!seenIds.has(key)) {
      seenIds.add(key);
      sideIds.push(key);
    }
  }

  const sideQuestions = sideIds.map((id) => ({
    id: asConversationId(id),
    parentId: conversationId,
    title: sideTitles.get(id) ?? null,
  }));

  return {
    conversationId,
    title,
    lastUserViewAt,
    sideQuestions,
  };
}

export function loadAnnotations(annotationsDirPath: string): LoadedAnnotations {
  const byConversation = new Map<string, AnnotationInfo>();
  const sideQuestionParent = new Map<string, { parentId: ConversationId; title: string | null }>();

  let entries: string[];
  try {
    entries = readdirSync(annotationsDirPath);
  } catch {
    return { byConversation, sideQuestionParent };
  }

  for (const filename of entries) {
    if (!filename.endsWith('.pbtxt')) continue;
    const conversationId = asConversationId(filename.slice(0, -'.pbtxt'.length));
    let text: string;
    try {
      text = readFileSync(join(annotationsDirPath, filename), 'utf8');
    } catch {
      continue;
    }

    const info = parsePbtxt(conversationId, text);
    byConversation.set(conversationId, info);
    for (const sq of info.sideQuestions) {
      sideQuestionParent.set(sq.id, { parentId: sq.parentId, title: sq.title });
    }
  }

  return { byConversation, sideQuestionParent };
}
