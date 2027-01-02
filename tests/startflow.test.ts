// Start flow tests (login -> character -> world): source checks for the screens, routes and wiring, plus the shared
// pieces they depend on. The live flow (register, create hero, play, delete, guest) was run in a browser against the
// dev server; these checks keep the pieces from drifting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootTarget, planResume } from '../src/core/bootRoutes';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const startflow = read('../src/core/startflow.ts');
const guestSave = read('../src/core/guestSave.ts');
const main = read('../src/main.ts');
const api = read('../server/api.ts');
const chars = read('../server/characters.ts');
const db = read('../server/db.ts');
const ui = read('../src/ui/ui.ts');
const css = read('../src/styles.css');
const gallery = read('../src/core/gallery.ts');
const portrait = read('../src/core/portrait.ts');
const fallback = read('../src/core/fallback.ts');
const html = read('../index.html');

test('login screen: title, slow world backdrop, sign in, create account, guest, lost password', () => {
  assert.ok(/class="sf-screen sf-login"/.test(startflow) && /HEAVENS AGE/.test(startflow) && /Frostbound Saga/.test(startflow), 'title screen');
  assert.ok(/export class WorldBackdrop/.test(startflow) && /buildPanorama\(/.test(startflow) && /createLinearGradient/.test(startflow), 'painted world backdrop on a 2D canvas');
  assert.ok(/about 30 fps is plenty for a slow pan/.test(startflow) && /prefers-reduced-motion: reduce/.test(startflow), 'slow pan with a still frame for reduced motion');
  assert.ok(!/from 'three'/.test(startflow), 'the login screen imports no 3D scene of its own');
  assert.ok(/id="sf-signin"/.test(startflow) && /id="sf-user"/.test(startflow) && /id="sf-pass"/.test(startflow), 'sign in form');
  assert.ok(/\/api\/auth\/login/.test(startflow), 'sign in calls the account API');
  assert.ok(/id="sf-create"/.test(startflow) && /\/api\/auth\/register/.test(startflow), 'create account form');
  assert.ok(/id="sf-guest"/.test(startflow) && /Continue as Guest/.test(startflow) && /enterGuest/.test(startflow), 'continue as guest');
  assert.ok(/Lost password\?/.test(startflow) && /\/api\/auth\/forgot/.test(startflow), 'lost password link sends a reset');
  assert.ok(/\/api\/auth\/reset/.test(startflow) && /resetToken/.test(startflow), 'reset link opens the new password form');
  assert.ok(/\/api\/auth\/logout/.test(startflow) && /signOut/.test(startflow), 'sign out');
});

test('character screen: class-look cards, create (race -> class -> name), play, delete with confirm', () => {
  assert.ok(/class="sf-screen sf-chars"/.test(startflow) && /id="sf-cards"/.test(startflow), 'character cards');
  assert.ok(/classLookFor\(c\.lineId, c\.tier\)/.test(startflow) && /cardBackground\(look\)/.test(startflow), 'cards use the class look and its colour background');
  assert.ok(/new PortraitStage\(240, 280\)/.test(startflow) && /portrait\.render\(canvases\[i\], classLookFor\(c\.lineId, c\.tier\), 'low', c\.race\)/.test(startflow), 'small class portrait from the shared portrait stage, with the card race look');
  for (const field of ['sf-cname', 'sf-cclass', 'Tier ${c.tierNo}', 'Level ${c.level}', 'sf-race', 'raceName', 'sf-ctown', 'town']) assert.ok(startflow.includes(field), `card shows ${field}`);
  assert.ok(/data-race=/.test(startflow) && /RACES\.map/.test(startflow), 'race picker');
  assert.ok(/data-line=/.test(startflow) && /JOB_LINES\.map/.test(startflow), 'class picker');
  assert.ok(/1 Race<\/span><span data-s="2">2 Class<\/span><span data-s="3">3 Name<\/span>/.test(startflow), 'steps in order: race, class, name');
  assert.ok(/id="sf-char-name"/.test(startflow) && /validCharacterName/.test(startflow), 'name field with validation');
  assert.ok(/\/api\/characters\/create/.test(startflow) && /\/api\/characters\/select/.test(startflow) && /\/api\/characters\/delete/.test(startflow), 'roster API calls');
  assert.ok(/Delete \$\{escapeHtml\(c\.name\)\}\?/.test(startflow) && /id="sf-confirm-del"/.test(startflow) && /id="sf-cancel"/.test(startflow), 'delete asks for a confirm');
  assert.ok(/GUEST_KEY/.test(guestSave) && /heavens_age_guest_chars/.test(guestSave) && /loadGuests|storeGuests/.test(startflow), 'guest roster stays in localStorage');
  assert.ok(/applyNewPlayerGifts\(save\)/.test(startflow) && /save\.race = race\.id; save\.lineId = lineId; save\.tier = 0;/.test(startflow), 'new guest hero gets race, class and the starter gifts');
});

test('world: Play hands the chosen character save to main.ts, which loads the game at that save', () => {
  assert.ok(/enterWorld\(save: PlayerSave, opts: EnterWorldOptions\)/.test(startflow) && /this\.opts\.enterWorld\(save, opts\)/.test(startflow), 'start flow hands over the save');
  assert.ok(/const \{ StartFlow \} = await import\('\.\/core\/startflow'\)/.test(main) && /new StartFlow\(\{ enterWorld/.test(main), 'main boots the start flow');
  assert.ok(/async function enterWorld\(save: PlayerSave/.test(main) && /runGame\(save, content, t0, opts\.fresh, opts\.authToken\)/.test(main), 'world starts with the chosen save');
  assert.ok(/snapshotToSave\(r\.data\.save\)/.test(startflow) && /save\.race = c\.race/.test(startflow), 'server character turns into a full save with its race');
  assert.ok(!/showAccount/.test(main) && !/showAccount\(/.test(ui), 'old single-save title screen is gone');
  assert.ok(/bootTarget\(window\.location\.search\)/.test(main) && /import\('\.\/core\/gallery'\)/.test(main) && /import\('\.\/core\/showcase'\)/.test(main), '?classes=1 and ?showcase=1 routes still load');
  assert.ok(/PortraitStage/.test(gallery) && /export class PortraitStage/.test(portrait), 'gallery and character screen share one portrait stage');
});

test('server: roster table, endpoints, profanity filter and legacy migration', () => {
  assert.ok(/CREATE TABLE IF NOT EXISTS characters/.test(db) && /CREATE TABLE IF NOT EXISTS active_character/.test(db), 'character tables');
  assert.ok(/JOIN characters c ON c\.id = a\.character_id/.test(db) && /UPDATE characters SET save_json = \?/.test(db), 'saves read and write the active character');
  for (const ep of ["p === '/api/characters' && req.method === 'GET'", "p === '/api/characters/create'", "p === '/api/characters/select'", "p === '/api/characters/delete'"]) assert.ok(api.includes(ep), ep);
  assert.ok(/hasProfanity\(typed\)/.test(chars) && /maskProfanity/.test(chars), 'profanity filter on character names');
  assert.ok(/legacySaveJson\(account\.id\)/.test(chars) && /DELETE FROM saves WHERE account_id/.test(chars), 'old single save migrates into the roster');
  assert.ok(/You need at least one character/.test(chars) && /MAX_CHARACTERS = 6/.test(chars), 'roster limits');
  assert.ok(/guard\.resetMove\(acc\.username\)/.test(api), 'Titan Guard movement state resets when another character is chosen');
  assert.ok(/hasHero\b/.test(api) && /createCharacter\(acc, body\)/.test(api), 'register still accepts an optional heroName');
});

test('layout: clean on a phone (one column) and on PC (card grid)', () => {
  assert.ok(/\.sf-cards \{ width: 100%; max-width: 1280px; display: grid; grid-template-columns: 1fr;/.test(css), 'one column on a phone');
  assert.ok(/@media \(min-width: 620px\) \{ \.sf-cards \{ grid-template-columns: repeat\(2/.test(css), 'two columns from 620 px');
  assert.ok(/@media \(min-width: 1020px\) \{ \.sf-cards \{ grid-template-columns: repeat\(3/.test(css), 'three columns on PC');
  assert.ok(/\.sf-classes \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); \}/.test(css) && /@media \(min-width: 620px\)/.test(css), 'five class picks in a row on PC');
  assert.ok(/\.sf-root \{ position: fixed; inset: 0; z-index: 20; pointer-events: auto; \}/.test(css), 'start flow layer sits above the game canvas');
  // Phone: the login form sits at the top of the screen, without scrolling: compact brand, no lead paragraph.
  const phone = css.slice(css.indexOf('@media (max-width: 640px) {'));
  assert.ok(/\.sf-login-wrap \{ justify-content: flex-start; padding: 8px 12px 44px; gap: 8px; \}/.test(phone), 'login column starts at the top on a phone');
  assert.ok(/\.sf-lead \{ display: none; \}/.test(phone), 'long lead paragraph is hidden on a phone');
  assert.ok(/\.sf-title \{ font-size: 30px;/.test(phone), 'compact title on a phone');
});

test('routes: only ?classes=1 and ?showcase=1 open separate pages; any other URL opens the login', () => {
  assert.equal(bootTarget('?classes=1'), 'classes');
  assert.equal(bootTarget('?showcase=1'), 'showcase');
  for (const url of ['', '?', '?classes', '?classes=0', '?classes=true', '?classes=2', '?showcase', '?showcase=0', '?foo=bar', '?session=abc', '?classes=1x', '?reset=tok', '?auth=google_failed', '?retry=abc']) {
    assert.equal(bootTarget(url), 'login', `"${url}" must open the login screen`);
  }
  assert.ok(/const target = bootTarget\(window\.location\.search\);/.test(main), 'main.ts routes through bootTarget');
  assert.ok(!/\.has\('classes'\)/.test(main) && !/\.has\('showcase'\)/.test(main), 'old loose ?classes / ?showcase checks are gone');
});

test('saved session never skips the login screen: it only offers "Continue as <name>" there, and the player presses it', () => {
  // 1. Pure decision: a valid saved session becomes an offer for the login screen. It never selects a screen.
  const chars = [{ id: 1, name: 'Astrid' }];
  const me = { ok: true, status: 200, data: { ok: true, username: 'Astrid', characters: chars, activeId: 1 } };
  const offer = planResume({ token: 'tok-123', me });
  assert.deepEqual(offer.session, { token: 'tok-123', username: 'Astrid', characters: chars, activeId: 1 });
  assert.equal(offer.clearToken, false);
  assert.deepEqual(Object.keys(offer).sort(), ['clearToken', 'session'], 'the offer has no screen or auto-continue flag');
  assert.deepEqual(planResume({ token: null, me }), { session: null, clearToken: false }, 'no token, no offer');
  assert.deepEqual(planResume({ token: 'tok', me: null }), { session: null, clearToken: false }, 'no account answer, no offer');
  assert.deepEqual(planResume({ token: 'tok', me: { ok: false, status: 401, data: {} } }), { session: null, clearToken: true }, 'rejected token is dropped');
  assert.deepEqual(planResume({ token: 'tok', me: { ok: false, status: 0, data: {} } }), { session: null, clearToken: false }, 'network failure keeps the token');
  // 2. Start flow source: open() shows the login screen at once and never opens the character screen.
  const openBody = startflow.slice(startflow.indexOf('async open(): Promise<void> {'), startflow.indexOf('void this.probeStart();') + 25);
  assert.ok(openBody.length > 100, 'open() found');
  assert.ok(/this\.showLogin\(/.test(openBody) && !/showCharacters/.test(openBody), 'open() shows the login screen and never calls showCharacters');
  assert.ok(!/accountMe\(|serverStatus\(/.test(openBody), 'open() does not wait on the network before the login screen shows');
  const probeBody = startflow.slice(startflow.indexOf('private async probeStart(): Promise<void> {'), startflow.indexOf('private applySessionOffer'));
  assert.ok(probeBody.length > 100 && /planResume\(/.test(probeBody) && !/showCharacters/.test(probeBody), 'the background session check never opens the character screen');
  const contBody = startflow.slice(startflow.indexOf('private continueSession(): void {'), startflow.indexOf('private leave(): void'));
  assert.ok(contBody.length > 40 && /showCharacters\(\)/.test(contBody), 'Continue as <name> is the only saved-session path to the character screen');
  assert.ok(/id="sf-continue" type="button">Continue as \$\{escapeHtml\(session\?\.username/.test(startflow), 'login card offers Continue as <name>');
  assert.ok(/el\.querySelector\('#sf-continue'\)\?\.addEventListener\('click', \(\) => this\.continueSession\(\)\)/.test(startflow), 'the Continue button must be pressed by the player');
  assert.ok(/id="sf-user"[^>]*value="\$\{escapeHtml\(session\?\.username/.test(startflow), 'the saved session fills the username field');
});

test('fallback login: plain form that posts to the API directly, with a Try again that reloads the start flow', () => {
  assert.ok(/export function showFallbackLogin/.test(fallback) && /id="fb-form"/.test(fallback) && /id="fb-user"/.test(fallback) && /id="fb-pass"/.test(fallback), 'plain fallback login form');
  assert.ok(/\/api\/auth\/login/.test(fallback) && /setSessionToken\(String\(r\.data\.token\)\)/.test(fallback), 'fallback signs in directly through the account API');
  assert.ok(!/from '\.\/startflow'/.test(fallback) && !/import\(/.test(fallback) && !/three/.test(fallback), 'fallback needs neither the start-flow chunk nor 3D');
  assert.ok(/id="fb-retry"[^>]*>Try again</.test(fallback) && /retryFreshLoad\(\)/.test(fallback) && /location\.replace\(/.test(fallback), 'Try again reloads from a fresh URL');
  assert.ok(/import \{ hideFallbackLogin, showFallbackLogin \} from '\.\/core\/fallback'/.test(main), 'fallback is bundled in the entry (static import)');
  const catchPart = main.slice(main.indexOf("await import('./core/startflow')"));
  assert.ok(/\} catch \(e\) \{[\s\S]{0,200}showFallbackLogin\(/.test(catchPart), 'a failed start-flow import shows the fallback login');
  assert.ok(/BOOT_WAIT_MS = 8000/.test(main) && /setTimeout\(\(\) => \{ if \(!startFlow\) showFallbackLogin\(/.test(main), 'a slow start-flow load falls back after a short wait');
  assert.ok(/hideFallbackLogin\(\);\s*bootNote\(false\);\s*await flow\.open\(\)/.test(main), 'the real login replaces the fallback when the chunk arrives late');
  assert.ok(/id="boot-note"/.test(html) && /__heavensBoot/.test(html) && /id="boot-retry"/.test(html), 'first-paint loading note with an entry-bundle watchdog and Try again');
});
