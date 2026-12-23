// Server test for guild sieges, citadel ownership, sales tax and tax collection (runs on a temporary database).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-siege-'));
process.env.HEAVENS_AGE_DATA_DIR = tmp;
process.env.HEAVENS_AGE_DB = path.join(tmp, 'test.db');

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: any) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 200) : ''); } }

const db = await import('../server/db');
const guilds = await import('../server/guilds');
const economy = await import('../server/economy');

const a1 = db.createAccount('siege_leader', 'secret-pass-1', null);
const a2 = db.createAccount('siege_other', 'secret-pass-2', null);
const s1 = economy.createHeroSave('Leader Hero'); s1.coins = '100000';
const s2 = economy.createHeroSave('Other Hero'); s2.coins = '100000'; s2.guildId = null;
db.storeSaveJson(a1.id, s1); db.storeSaveJson(a2.id, s2);

// Find the next weekly siege window (Saturday 18:00-22:00 UTC by default).
let t = Date.now();
for (let i = 0; i < 14 * 24; i++) { t += 3600_000; if (guilds.siegeState(t).open) break; }
check('a weekly siege window exists within 14 days', guilds.siegeState(t).open, new Date(t).toISOString());
const st = guilds.siegeState(t);
check('siege window lasts 4 hours', st.endsAt - st.startsAt === 4 * 3600_000, (st.endsAt - st.startsAt) / 3600_000);
check('attack outside the window is refused', guilds.attackCitadel(a1.id, 'siege_leader', 0, 60, st.endsAt + 1000).ok === false);

const r1 = guilds.createGuild(a1.id, 'Leader Hero', 'siege_leader', 'Iron Wolves', 60);
check('guild created', r1.ok, r1.message);
check('second guild with the same name is refused', guilds.createGuild(a2.id, 'Other Hero', 'siege_other', 'iron wolves', 60).ok === false);
const r2 = guilds.createGuild(a2.id, 'Other Hero', 'siege_other', 'Rival Crew', 10);
check('rival guild created', r2.ok, r2.message);

// NPC garrison holds all citadels at defence 30; a level-60 attacker always wins (40 + 60 + 0..24 > 30).
const atk = guilds.attackCitadel(a1.id, 'siege_leader', 0, 60, t);
check('guild attack inside the window wins against the NPC garrison', atk.ok && atk.won === true, atk.message);
check('second attack by the same guild in the same window is refused', guilds.attackCitadel(a1.id, 'siege_leader', 0, 60, t).ok === false);
const own = guilds.citadelOwners(t)[0];
check('winner owns the citadel until the end of the window (next siege)', !!own && own.guildName === 'Iron Wolves' && own.until === st.endsAt, own);
check('ownership expires after the window', guilds.citadelOwners(st.endsAt + 1)[0] === undefined);

// Rival guild attacks the holder: 40 + 10 + rand(0..24) = 50..74 vs holder power (>= 100) → loses.
const rv = guilds.attackCitadel(a2.id, 'siege_other', 0, 10, t);
check('rival attack resolves against the holder and can lose', rv.ok && rv.won === false && /holds/.test(rv.message), rv.message);

// Tax: only the owning guild leader, whole number 0..7.
check('tax above 7% is refused', guilds.setCitadelTax(a1.id, 0, 8, t).ok === false);
check('negative tax is refused', guilds.setCitadelTax(a1.id, 0, -1, t).ok === false);
check('tax on a citadel nobody owns is refused', guilds.setCitadelTax(a1.id, 1, 3, t).ok === false);
check('non-leader cannot set the tax', guilds.setCitadelTax(a2.id, 0, 5, t).ok === false);
check('owning guild leader sets the tax to 5%', guilds.setCitadelTax(a1.id, 0, 5, t).ok === true);
check('another guild cannot set the tax', guilds.setCitadelTax(a2.id, 0, 1, t).ok === false);
check('ownership record now has tax 5', guilds.citadelOwners(t)[0].tax === 5);
check('member XP bonus is +5% while the guild holds a citadel', guilds.guildBonus(a1.id, t) === 0.05 && guilds.guildBonus(a2.id, t) === 0);

// Buy from an NPC shop in that citadel: buyer pays price + 5% (rounded up), tax goes to the guild bank.
const before2 = BigInt(db.loadSaveJson(a2.id)!.coins);
const bankBefore = BigInt(guilds.guildOf(a1.id)!.bank);
const base = economy.items.get('potion_health')!;
const price = BigInt(base.price);
const expectedTax = (price * 5n + 99n) / 100n;
const res = economy.applyAction(a2.id, 'siege_other', { type: 'buy', baseId: 'potion_health', qty: 1, continent: 0 });
const after2 = BigInt(db.loadSaveJson(a2.id)!.coins);
const bankAfter = BigInt(guilds.guildOf(a1.id)!.bank);
check('shop purchase succeeds', res.ok === true, res.message);
check('buyer is charged base price + 5% tax', before2 - after2 === price + expectedTax, { charged: (before2 - after2).toString(), expected: (price + expectedTax).toString() });
check('tax goes to the owning guild bank', bankAfter - bankBefore === expectedTax, { gain: (bankAfter - bankBefore).toString(), expectedTax: expectedTax.toString() });
check('purchase message shows the citadel tax and owner', typeof res.message === 'string' && /5% citadel sales tax/.test(res.message) && /Iron Wolves/.test(res.message), res.message);
const snap = economy.snapshot(db.loadSaveJson(a2.id)!, a2.id);
check('snapshot shows citadel owner, tax and siege state to the client', snap.citadels?.[0]?.tax === 5 && snap.citadels?.[0]?.guildName === 'Iron Wolves' && typeof snap.siege?.open === 'boolean');
// Buy on another continent is untaxed.
const before3 = BigInt(db.loadSaveJson(a2.id)!.coins);
economy.applyAction(a2.id, 'siege_other', { type: 'buy', baseId: 'potion_health', qty: 1, continent: 3 });
const after3 = BigInt(db.loadSaveJson(a2.id)!.coins);
check('purchase in a citadel with no owner has no tax', before3 - after3 === price, (before3 - after3).toString());

console.log(`\nRESULT ${pass} passed, ${fail} failed`);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(fail ? 1 : 0);
