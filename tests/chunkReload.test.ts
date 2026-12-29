// Update recovery tests: a lazy chunk that fails to load after a deploy (for example MENU -> Armory in a tab that
// still runs the old bundle) reloads the page once and says so plainly. A second failure in the same tab session
// must not reload again, so a real network failure cannot loop. Also checks the wiring in the game start/menu flow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHUNK_RELOAD_FLAG,
  CHUNK_RELOAD_MANUAL_TEXT,
  CHUNK_RELOAD_TEXT,
  isChunkLoadError,
  recoverFromChunkLoadError
} from '../src/core/chunkReload';

const read = (rel: string): string => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const ui = read('src/ui/ui.ts');
const main = read('src/main.ts');
const data = read('src/data/index.ts');
const helper = read('src/core/chunkReload.ts');

function fakeSession() {
  const store = new Map<string, string>();
  const notices: Array<{ text: string; kind: string }> = [];
  let reloads = 0;
  const deps = {
    hasReloaded: () => store.get(CHUNK_RELOAD_FLAG) === '1',
    markReloaded: () => { store.set(CHUNK_RELOAD_FLAG, '1'); },
    reload: () => { reloads++; },
    notify: (text: string, kind: 'info' | 'bad') => { notices.push({ text, kind }); }
  };
  return { store, notices, deps, reloads: () => reloads };
}

test('chunk reload guard: first failure reloads once with a plain message; second failure only asks for a manual reload', () => {
  const s = fakeSession();
  // First failure: mark the session, show the short message, reload.
  assert.equal(recoverFromChunkLoadError(s.deps), 'reloading');
  assert.equal(s.reloads(), 1, 'reloads once on the first failure');
  assert.equal(s.store.get(CHUNK_RELOAD_FLAG), '1', 'session flag is set before the reload');
  assert.deepEqual(s.notices, [{ text: CHUNK_RELOAD_TEXT, kind: 'info' }], 'one-line "updated, reloading" message');
  assert.match(CHUNK_RELOAD_TEXT, /updated/i);
  // Second failure in the same session (for example a real network failure after the reload): no second reload.
  assert.equal(recoverFromChunkLoadError(s.deps), 'manual');
  assert.equal(s.reloads(), 1, 'never reloads a second time');
  assert.equal(s.notices.length, 2);
  assert.deepEqual(s.notices[1], { text: CHUNK_RELOAD_MANUAL_TEXT, kind: 'bad' }, 'plain message asking to reload the page');
  assert.match(CHUNK_RELOAD_MANUAL_TEXT, /reload the page/i);
  // A third failure still does not reload.
  assert.equal(recoverFromChunkLoadError(s.deps), 'manual');
  assert.equal(s.reloads(), 1, 'the guard holds for the rest of the session');
  assert.equal(s.notices.length, 3);
  assert.deepEqual(CHUNK_RELOAD_TEXT, 'The game was updated. Reloading…');
});

test('chunk reload guard: a new session (flag cleared after a chunk loads) may reload once again', () => {
  const s = fakeSession();
  recoverFromChunkLoadError(s.deps);
  assert.equal(s.reloads(), 1);
  s.store.delete(CHUNK_RELOAD_FLAG); // clearChunkReloadMark() runs when a lazy chunk loads after the reload
  assert.equal(recoverFromChunkLoadError(s.deps), 'reloading');
  assert.equal(s.reloads(), 2, 'the next update in the same tab gets its own one automatic reload');
});

test('chunk reload guard: only real lazy-chunk import errors trigger the recovery', () => {
  for (const msg of [
    'Failed to fetch dynamically imported module: https://heavens.example/assets/panels-abc123.js',
    'error loading dynamically imported module: https://heavens.example/assets/panels-abc123.js',
    'Importing a module script failed.',
    'Loading chunk panels-abc123 failed.',
    'ChunkLoadError: Loading chunk 42 failed.'
  ]) assert.ok(isChunkLoadError(new Error(msg)), msg);
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: x')), true);
  for (const msg of ['Cannot read properties of null', 'Panels is not a constructor', '']) assert.equal(isChunkLoadError(new Error(msg)), false, `"${msg}" is not a chunk load error`);
});

test('wiring: openPanel, start flow and content load recover; the retry reset stays; no panel behaviour changes', () => {
  // openPanel keeps the null reset so a later click retries the load.
  const open = ui.slice(ui.indexOf('async openPanel('), ui.indexOf('async closePanel('));
  assert.ok(/this\.panelsLoading = null;/.test(open), 'panelsLoading is reset so a later click retries');
  assert.ok(/import\('\.\/panels'\)\.then\(\(m\) => \{ clearChunkReloadMark\(\); this\.panels = new m\.Panels\(this, g\); \}\)/.test(open), 'panels chunk still lazy-loaded; mark cleared on success');
  assert.ok(/if \(isChunkLoadError\(err\)\) recoverChunkLoad\(\(text, k\) => this\.toast\(text, k\)\);/.test(open), 'chunk failure in openPanel calls the recovery and shows the message');
  assert.ok(/else this\.toast\('Could not load menu: ' \+ String\(err\), 'bad'\);/.test(open), 'other errors keep the old toast');
  assert.ok(/this\.panels\?\.open\(kind, data\);/.test(open), 'panel opens as before when the chunk loads');
  // Start flow chunk in boot() and content chunks in enterWorld().
  assert.ok(/const \{ StartFlow \} = await import\('\.\/core\/startflow'\);[\s\S]{0,80}clearChunkReloadMark\(\);/.test(main), 'start-flow load clears the mark');
  assert.ok(/if \(isChunkLoadError\(e\)\) recoverChunkLoad\(\(text\) => showFallbackLogin\(text\)\);/.test(main), 'start-flow chunk failure recovers once, then shows the plain fallback login');
  assert.ok(/if \(isChunkLoadError\(e\)\) recoverChunkLoad\(\(text, k\) => ui\.toast\(text, k\)\);[\s\S]{0,40}else fatal\(e\);/.test(main), 'content chunk failure recovers once, then shows the error as before');
  assert.ok(/clearChunkReloadMark\(\);/.test(data), 'content load clears the mark');
  // Helper: sessionStorage flag, fresh-URL reload, one reload only.
  assert.ok(/window\.sessionStorage\.getItem\(CHUNK_RELOAD_FLAG\)/.test(helper) && /window\.sessionStorage\.setItem\(CHUNK_RELOAD_FLAG, '1'\)/.test(helper) && /window\.sessionStorage\.removeItem\(CHUNK_RELOAD_FLAG\)/.test(helper), 'flag lives in sessionStorage');
  assert.ok(/window\.location\.replace\(u\.toString\(\)\)/.test(helper) && /window\.location\.reload\(\)/.test(helper), 'reloads from a fresh URL');
  assert.ok(/if \(deps\.hasReloaded\(\)\) \{[\s\S]{0,120}return 'manual';[\s\S]{0,120}\}[\s\S]{0,80}deps\.markReloaded\(\);/.test(helper), 'the flag is checked before the mark and the reload');
  assert.ok(helper.indexOf('deps.reload()') > helper.indexOf('deps.markReloaded()'), 'flag is written before the reload starts');
});
