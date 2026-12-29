/**
 * LRC and Enhanced LRC parser.
 * Supports:
 *  - [mm:ss.xx] / [mm:ss.xxx] / [m:ss] line timestamps, several per line
 *  - <mm:ss.xx> word timestamps (Enhanced LRC, A2 extension)
 *  - metadata tags [ti:], [ar:], [al:], [by:], [offset:]
 *  - plain text without timestamps (returned as unsynced text)
 */

export interface LyricWord {
  /** Start time in ms, already adjusted by the file offset. */
  time: number;
  text: string;
}

export interface LyricLine {
  /** Start time in ms, already adjusted by the file offset. */
  time: number;
  /** End time in ms when known (next line start minus a small gap), else null. */
  end: number | null;
  text: string;
  words: LyricWord[] | null;
}

export interface LrcMeta {
  title?: string;
  artist?: string;
  album?: string;
  by?: string;
  offset: number;
}

export interface ParsedLyrics {
  synced: boolean;
  lines: LyricLine[];
  plainLines: string[];
  meta: LrcMeta;
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const META_TAG = /^\[(ti|ar|al|by|offset|length|re|ve|tool|encoding):([^\]]*)\]$/i;

function fractionToMs(frac: string | undefined): number {
  if (!frac) return 0;
  if (frac.length === 1) return parseInt(frac, 10) * 100;
  if (frac.length === 2) return parseInt(frac, 10) * 10;
  return parseInt(frac.slice(0, 3), 10);
}

export function toMs(min: string, sec: string, frac?: string): number {
  return parseInt(min, 10) * 60000 + parseInt(sec, 10) * 1000 + fractionToMs(frac);
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function parseWords(text: string, offset: number, lineTime: number): { words: LyricWord[] | null; plain: string } {
  WORD_TAG.lastIndex = 0;
  if (!WORD_TAG.test(text)) {
    return { words: null, plain: cleanText(text) };
  }
  WORD_TAG.lastIndex = 0;
  const words: LyricWord[] = [];
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let pendingPrefix = "";
  while ((match = WORD_TAG.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index);
    const time = Math.max(0, toMs(match[1], match[2], match[3]) - offset);
    if (before.length > 0) {
      if (words.length === 0) {
        pendingPrefix = before;
      } else {
        // Text between two word tags belongs to the previous word.
        words[words.length - 1].text += before;
      }
    }
    void lineTime;
    words.push({ time, text: "" });
    lastIndex = match.index + match[0].length;
  }
  const tail = text.slice(lastIndex);
  if (words.length > 0) {
    words[words.length - 1].text += tail;
  }
  if (pendingPrefix.trim().length > 0) {
    // Text before the first word tag: attach to the first word as a prefix.
    words[0].text = pendingPrefix + words[0].text;
  }
  const cleaned = words.map((w) => ({ time: w.time, text: cleanWord(w.text) })).filter((w) => w.text.length > 0);
  if (cleaned.length === 0) return { words: null, plain: cleanText(text) };
  return { words: cleaned, plain: cleaned.map((w) => w.text).join(" ") };
}

function cleanWord(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^\s+/, "").trimEnd().replace(/\s+$/, " ");
}

function cleanText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function parseLrc(input: string): ParsedLyrics {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const meta: LrcMeta = { offset: 0 };
  const raw: { time: number; text: string }[] = [];
  const plainLines: string[] = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const metaMatch = META_TAG.exec(line);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const value = metaMatch[2].trim();
      if (key === "ti") meta.title = value;
      else if (key === "ar") meta.artist = value;
      else if (key === "al") meta.album = value;
      else if (key === "by") meta.by = value;
      else if (key === "offset") {
        const n = parseInt(value.replace("+", ""), 10);
        if (!Number.isNaN(n)) meta.offset = n;
      }
      continue;
    }
    TIME_TAG.lastIndex = 0;
    const times: number[] = [];
    let m: RegExpExecArray | null;
    let lastEnd = 0;
    while ((m = TIME_TAG.exec(line)) !== null) {
      if (m.index !== lastEnd) break; // only leading timestamps
      times.push(toMs(m[1], m[2], m[3]));
      lastEnd = m.index + m[0].length;
    }
    const content = line.slice(lastEnd);
    if (times.length === 0) {
      if (!/^\[[a-z]{2,10}:[^\]]*\]$/i.test(line) && content.trim().length >= 0 && line.length > 0) {
        plainLines.push(cleanText(stripInlineWords(line)));
      }
      continue;
    }
    for (const t of times) raw.push({ time: t, text: content });
  }

  // LRC offset: a positive offset shows lyrics sooner, so subtract it.
  const offset = meta.offset;
  if (raw.length === 0) {
    return { synced: false, lines: [], plainLines, meta };
  }
  raw.sort((a, b) => a.time - b.time);

  const lines: LyricLine[] = [];
  for (let i = 0; i < raw.length; i++) {
    const { time, text: content } = raw[i];
    const adj = Math.max(0, time - offset);
    const { words, plain } = parseWords(content, offset, adj);
    lines.push({ time: adj, end: null, text: plain, words });
  }
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1];
    const line = lines[i];
    let end: number | null = null;
    if (line.words && line.words.length > 0) {
      // Word timing exists: line ends at the next line or last word + 1s.
      const lastWord = line.words[line.words.length - 1].time;
      end = next ? Math.min(next.time, lastWord + 1200) : lastWord + 1200;
      if (end < lastWord) end = lastWord + 600;
    } else if (next) {
      end = next.time;
    } else {
      end = line.time + 4000;
    }
    line.end = end;
  }
  // Remove empty timed lines (common in LRC files as gaps) but keep structure.
  const filtered = lines.filter((l) => l.text.trim().length > 0 || (l.words && l.words.length > 0));
  return { synced: true, lines: filtered, plainLines, meta };
}

function stripInlineWords(s: string): string {
  return s.replace(WORD_TAG, "");
}

export function parsePlainLyrics(text: string): ParsedLyrics {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  return { synced: false, lines: [], plainLines: lines, meta: { offset: 0 } };
}
