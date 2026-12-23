// Server-side profanity filter. Reads a plain text word list from a file (default config/badwords.txt,
// override with BADWORDS_FILE) and reloads it when the file changes, so edits need no rebuild.
// Matches whole words only: normal words that merely contain a listed word (class, assassin, Scunthorpe) are untouched.
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_FILE = path.resolve(process.cwd(), 'config', 'badwords.txt');
const LIST_FILE = process.env.BADWORDS_FILE || DEFAULT_FILE;

interface WordCache { mtimeMs: number; size: number; words: Set<string>; }
let cache: WordCache | null = null;

function loadWords(): Set<string> {
  try {
    const st = fs.statSync(LIST_FILE);
    if (cache && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.words;
    const words = new Set<string>();
    for (const line of fs.readFileSync(LIST_FILE, 'utf8').split(/\r?\n/)) {
      const w = line.trim().toLowerCase();
      if (!w || w.startsWith('#')) continue;
      if (/^[a-z]+$/.test(w)) words.add(w);
    }
    cache = { mtimeMs: st.mtimeMs, size: st.size, words };
    return words;
  } catch {
    cache = { mtimeMs: 0, size: 0, words: new Set() };
    return cache.words;
  }
}

/** Collapses long runs of the same letter so "fuuuck" matches "fuck". */
function squash(w: string): string { return w.replace(/(.)\1{2,}/g, '$1'); }
/** Collapses two repeated letters ("fuuck" → "fuck") for a second chance at matching. */
function squash2(w: string): string { return w.replace(/(.)\1+/g, '$1'); }

function findWords(text: string): { start: number; end: number }[] {
  const words = loadWords(); if (words.size === 0) return [];
  const out: { start: number; end: number }[] = [];
  const re = /[A-Za-z]+/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const low = m[0].toLowerCase();
    if (words.has(low) || words.has(squash(low)) || words.has(squash2(low))) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** Replaces every listed word with asterisks of the same length. Other characters stay as they are. */
export function maskProfanity(input: string): string {
  const text = String(input ?? '');
  if (!text) return text;
  const hits = findWords(text);
  if (hits.length === 0) return text;
  let out = ''; let pos = 0;
  for (const h of hits) { out += text.slice(pos, h.start) + '*'.repeat(h.end - h.start); pos = h.end; }
  return out + text.slice(pos);
}

export function hasProfanity(input: string): boolean { return findWords(String(input ?? '')).length > 0; }

/** File path in use (shown in server start log). */
export function wordListPath(): string { return LIST_FILE; }
