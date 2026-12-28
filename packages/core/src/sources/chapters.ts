import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConversationId, SessionChapter } from '../types.ts';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

interface VarintResult {
  value: number;
  next: number;
}

function readVarint(buf: Uint8Array, offset: number, end: number): VarintResult | null {
  let result = 0;
  let multiplier = 1;
  let overflow = false;

  for (let i = 0; i < 10; i++) {
    const pos = offset + i;
    if (pos >= end) return null;
    const byte = buf[pos]!;
    if (!overflow && (i < 7 || (i === 7 && (byte & 0x7f) <= 0x0f))) {
      result += (byte & 0x7f) * multiplier;
    } else if ((byte & 0x7f) !== 0) {
      overflow = true;
    }
    multiplier *= 128;
    if ((byte & 0x80) === 0) {
      return { value: overflow ? Number.POSITIVE_INFINITY : result, next: pos + 1 };
    }
  }

  return null;
}

function skipField(
  buf: Uint8Array,
  wireType: number,
  offset: number,
  end: number,
): number | null {
  if (wireType === 0) {
    const v = readVarint(buf, offset, end);
    return v ? v.next : null;
  }
  if (wireType === 1) {
    return offset + 8 <= end ? offset + 8 : null;
  }
  if (wireType === 2) {
    const len = readVarint(buf, offset, end);
    if (!len || len.next + len.value > end) return null;
    return len.next + len.value;
  }
  if (wireType === 5) {
    return offset + 4 <= end ? offset + 4 : null;
  }
  return null;
}

function decodePrintableTitle(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return null;
  let decoded: string;
  try {
    decoded = UTF8_DECODER.decode(bytes);
  } catch {
    return null;
  }

  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
      return null;
    }
  }

  const trimmed = decoded.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function decodeChapterEntry(
  buf: Uint8Array,
  start: number,
  end: number,
): SessionChapter | null {
  let offset = start;
  let startStep: number | null = null;
  let endStep: number | null = null;
  let title: string | null = null;

  while (offset < end) {
    const tag = readVarint(buf, offset, end);
    if (!tag) return null;
    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value & 0x07;
    if (fieldNumber <= 0) return null;
    offset = tag.next;

    if (fieldNumber === 1 && wireType === 0) {
      const v = readVarint(buf, offset, end);
      if (!v) return null;
      startStep = Number.isSafeInteger(v.value) ? v.value : null;
      offset = v.next;
    } else if (fieldNumber === 2 && wireType === 0) {
      const v = readVarint(buf, offset, end);
      if (!v) return null;
      endStep = Number.isSafeInteger(v.value) ? v.value : null;
      offset = v.next;
    } else if (fieldNumber === 3 && wireType === 2) {
      const len = readVarint(buf, offset, end);
      if (!len || len.next + len.value > end) return null;
      title = decodePrintableTitle(buf.subarray(len.next, len.next + len.value));
      offset = len.next + len.value;
    } else {
      const next = skipField(buf, wireType, offset, end);
      if (next === null) return null;
      offset = next;
    }
  }

  if (!title) return null;
  return { title, startStep, endStep };
}

export function decodeChapterTitlesBuffer(buf: Uint8Array): SessionChapter[] {
  const chapters: SessionChapter[] = [];
  let offset = 0;

  while (offset < buf.length) {
    const tag = readVarint(buf, offset, buf.length);
    if (!tag) return [];
    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value & 0x07;
    if (fieldNumber <= 0) return [];
    offset = tag.next;

    if (fieldNumber === 1 && wireType === 2) {
      const len = readVarint(buf, offset, buf.length);
      if (!len || len.next + len.value > buf.length) return [];
      const chapter = decodeChapterEntry(buf, len.next, len.next + len.value);
      if (!chapter) {
        offset = len.next + len.value;
        continue;
      }
      chapters.push(chapter);
      offset = len.next + len.value;
    } else {
      const next = skipField(buf, wireType, offset, buf.length);
      if (next === null) return [];
      offset = next;
    }
  }

  return chapters;
}

export function loadSessionChapters(
  chapterTitlesDirPath: string,
  conversationId: ConversationId,
): SessionChapter[] {
  let raw: Uint8Array;
  try {
    raw = readFileSync(join(chapterTitlesDirPath, `${conversationId}.pb`));
  } catch {
    return [];
  }
  return decodeChapterTitlesBuffer(raw);
}
