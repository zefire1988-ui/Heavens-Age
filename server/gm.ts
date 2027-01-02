// GM role bootstrap + GM chat commands. Passwords are generated randomly at first start; nothing is hardcoded.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PlayerSave, Slot } from '../shared/types';
import { raw, createAccount, loadSaveJson, storeSaveJson, hashPassword, DATA_DIR } from './db';
import { INVENTORY_SIZE, xpForLevel, xpForLevel as _xpForLevel, levelFromXp, LEVEL_CAP } from '../shared/constants';
import { addToBag, equipFromInventory, grantPremium, findInstance } from '../src/systems/inventory';
import { items, monstersById, worldJson } from './content';
import { createHeroSave } from './economy';
import { ensureExt } from './quests';
import { PETS, MOUNTS, findPet, findMount } from '../shared/pets';
import { FASHION_SETS, findFashion } from '../shared/fashion';
import { continentAt } from '../shared/world-data';
import { GM_ZONE_TELEPORT_MESSAGE } from '../shared/continentZones';

export interface GmCtx { announce: (text: string) => void; kick: (name: string) => string | null; mute: (name: string) => string | null; spawn: (monsterId: string) => string | null; }

function randToken(bytes: number): string { return crypto.randomBytes(bytes).toString('base64url'); }

/** Creates two GM accounts on first start and prints their credentials once. */
export function bootstrapGmAccounts(): void {
  try {
    const have = raw.get("SELECT COUNT(*) AS c FROM accounts WHERE role = 'gm'");
    if (Number(have?.c ?? 0) >= 2) return;
    const lines: string[] = [];
    const created: string[] = [];
    let idx = Number(have?.c ?? 0) + 1;
    for (let n = idx; n <= 2; n++) {
      const username = `gm_${randToken(4).replace(/[^A-Za-z0-9]/g, 'x').slice(0, 5).toLowerCase()}`;
      const password = randToken(18);
      const acc = createAccount(username, password, null, 'local');
      raw.run("UPDATE accounts SET role = 'gm' WHERE id = ?", acc.id);
      storeSaveJson(acc.id, createHeroSave(`Warden ${n}`));
      created.push(username);
      lines.push(`username: ${username}\npassword: ${password}\n`);
    }
    const file = path.join(DATA_DIR, 'gm-accounts.txt');
    fs.writeFileSync(file, `Heavens Age GM accounts (generated ${new Date().toISOString()})\nKeep this file private. Delete it after you save the passwords.\n\n${lines.join('\n')}`, { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch { /* ignore */ }
    console.log('================================================================');
    console.log('[heavens-age] GM accounts created. These passwords are shown ONCE:');
    for (const l of lines) console.log('  ' + l.trim().replace('\n', '  '));
    console.log(`  Saved with owner-only permissions to: ${file}`);
    console.log('================================================================');
  } catch (e) { console.error('[heavens-age] GM bootstrap failed:', e); }
}

const HELP = [
  'GM commands:',
  '/give <itemId> [count] — add an item to your bag',
  '/giveequip <itemId> [count] — add and equip an item',
  '/givepremium <itemId> — grant a pet, mount or fashion or the Item Amp scroll',
  '/givestone <id> [count] — give an upgrade stone',
  '/givecoins <amount> — add Omega Coins',
  '/setlevel <n> — set your level (1-200)',
  '/teleport <x> <y> <z> — teleport within your current continent',
  '/spawn <monsterId> — spawn a monster near you',
  '/heal — restore your health and mana',
  '/invisible — toggle GM invisibility',
  '/kick <player> — disconnect a player',
  '/mute <player> — mute a player for this server session',
  '/announce <text> — broadcast a message to all players',
  '/help — show this list'
].join('\n');

export interface GmResult { ok: boolean; message: string; save?: any; teleport?: { x: number; y: number; z: number; continent: number }; spawnId?: string; }

export function runGmCommand(account: any, rawCmd: string, ctx: GmCtx): GmResult {
  if (String(account.role) !== 'gm') return { ok: false, message: 'Only GM accounts can use GM commands.' };
  const text = String(rawCmd ?? '').trim().slice(0, 300);
  if (!text.startsWith('/')) return { ok: false, message: 'GM commands start with /.' };
  const parts = text.slice(1).split(/\s+/);
  const cmd = (parts.shift() ?? '').toLowerCase();
  const arg = parts;
  try { raw.run('INSERT INTO gm_log (ts, account, command) VALUES (?, ?, ?)', Date.now(), account.username, text); } catch { /* ignore */ }
  console.log(`[gm] ${account.username} at ${new Date().toISOString()}: ${text}`);
  const save = loadSaveJson(account.id) as PlayerSave | null;
  if (!save) return { ok: false, message: 'No hero save found for this GM account.' };
  const done = (message: string, extra: Partial<GmResult> = {}): GmResult => { storeSaveJson(account.id, save); return { ok: true, message, save, ...extra }; };
  const deny = (message: string): GmResult => ({ ok: false, message });
  const countArg = (def: number, max: number): number => { const n = Math.floor(Number(arg[1])); return Number.isFinite(n) && n >= 1 ? Math.min(max, n) : def; };
  switch (cmd) {
    case 'help': return { ok: true, message: HELP };
    case 'give': {
      const id = String(arg[0] ?? ''); const base = items.get(id);
      if (!base) return deny(`Unknown item id "${id.slice(0, 40)}".`);
      const count = countArg(1, base.stack ? 999 : 20);
      const left = addToBag(save.inventory, id, count, items, INVENTORY_SIZE);
      if (left > 0) return deny('Bag is full.');
      return done(`Gave ${count} × ${base.name}.`);
    }
    case 'giveequip': {
      const id = String(arg[0] ?? ''); const base = items.get(id);
      if (!base) return deny(`Unknown item id "${id.slice(0, 40)}".`);
      if (!base.slot) return done(`Gave ${base.name}. (It is not gear, so it stays in the bag.)`, {});
      const inst = { uid: 'gm_' + crypto.randomBytes(5).toString('hex'), baseId: id, plus: 0, count: 1 };
      save.inventory.push(inst);
      const r = equipFromInventory(save, inst.uid, items);
      return done(r.ok ? `Equipped ${base.name}.` : `Gave ${base.name} (could not equip: ${r.reason ?? 'no slot'}).`);
    }
    case 'givepremium': {
      const id = String(arg[0] ?? '');
      if (id === 'scroll_item_amp') { const r = grantPremium(save, 'boost', id, items); return r.ok ? done(r.message) : deny(r.message); }
      if (findPet(id)) { const r = grantPremium(save, 'pet', id, items); if (r.ok) save.activePet = save.activePet ?? id; return r.ok ? done(r.message) : deny(r.message); }
      if (findMount(id)) { const r = grantPremium(save, 'mount', id, items); return r.ok ? done(r.message) : deny(r.message); }
      if (findFashion(id)) { const r = grantPremium(save, 'fashion', id, items); return r.ok ? done(r.message) : deny(r.message); }
      return deny(`Unknown premium id "${id.slice(0, 40)}". Try a pet id, mount id, fashion id or scroll_item_amp.`);
    }
    case 'givestone': {
      const id = String(arg[0] ?? '');
      const base = items.get(id);
      if (!base || (base.kind !== 'stone_eq' && base.kind !== 'stone_acc')) return deny(`"${id.slice(0, 40)}" is not an upgrade stone (for example stone_eq_1 or stone_acc_3).`);
      const count = countArg(1, 99);
      if (addToBag(save.inventory, id, count, items, INVENTORY_SIZE) > 0) return deny('Bag is full.');
      return done(`Gave ${count} × ${base.name}.`);
    }
    case 'givecoins': {
      let amt: bigint; try { amt = BigInt(String(arg[0] ?? '')); } catch { return deny('Usage: /givecoins <amount>'); }
      if (amt < 1n || amt > 10_000_000_000_000n) return deny('Amount must be between 1 and 10,000,000,000,000.');
      save.coins = (BigInt(save.coins ?? '0') + amt).toString();
      return done(`Added ${amt.toLocaleString('en-US')} Omega Coins.`);
    }
    case 'setlevel': {
      const n = Math.floor(Number(arg[0])); if (!Number.isFinite(n) || n < 1 || n > LEVEL_CAP) return deny(`Usage: /setlevel <1-${LEVEL_CAP}>`);
      const old = levelFromXp(save.xp);
      save.xp = xpForLevel(n); save.level = n;
      if (n > old) (save as any).attrPoints = (Number((save as any).attrPoints) || 0) + (n - old) * 5;
      return done(`Level set to ${n}.`);
    }
    case 'teleport': {
      const x = Number(arg[0]), y = Number(arg[1]), z = Number(arg[2]);
      if (![x, y, z].every(Number.isFinite)) return deny('Usage: /teleport <x> <y> <z>');
      const cx = Math.max(-5950, Math.min(5950, x)), cz = Math.max(-7450, Math.min(7450, z));
      const continent = continentAt(cx, cz);
      // Zones are closed: GM teleport stays on the GM's current continent. Cross-zone travel uses a citadel crystal.
      if (continent !== continentAt(save.pos.x, save.pos.z)) return deny(GM_ZONE_TELEPORT_MESSAGE);
      save.pos = { x: cx, y: Number.isFinite(y) ? y : 26, z: cz, yaw: save.pos?.yaw ?? 0 };
      ensureExt(save); save.flags['pos_continent'] = continent;
      return done(`Teleported to (${cx.toFixed(0)}, ${y.toFixed(0)}, ${cz.toFixed(0)}) on continent ${continent}.`, { teleport: { x: cx, y, z: cz, continent } });
    }
    case 'spawn': {
      const id = String(arg[0] ?? ''); if (!monstersById.has(id)) return deny(`Unknown monster id "${id.slice(0, 40)}".`);
      const who = ctx.spawn(id);
      return done(who ? `Spawned ${monstersById.get(id).name} (${id}) near you.` : 'No eligible online continent to spawn on; nothing spawned.', { spawnId: id });
    }
    case 'heal': { (save as any).hp = 999999; (save as any).mp = 999999; return done('Restored full health and mana.'); }
    case 'invisible': { ensureExt(save); const cur = save.flags['gm_invisible'] === 1; save.flags['gm_invisible'] = cur ? 0 : 1; return done(cur ? 'GM invisibility off.' : 'GM invisibility on.'); }
    case 'kick': {
      const name = arg.join(' ').trim(); if (!name) return deny('Usage: /kick <player>');
      const who = ctx.kick(name); return who ? done(`Kicked ${who}.`) : deny(`No online player named "${name.slice(0, 24)}".`);
    }
    case 'mute': {
      const name = arg.join(' ').trim(); if (!name) return deny('Usage: /mute <player>');
      const who = ctx.mute(name); return who ? done(`${who} is now muted for this server session.`) : deny(`No online player named "${name.slice(0, 24)}".`);
    }
    case 'announce': {
      const msg = arg.join(' ').trim(); if (!msg) return deny('Usage: /announce <text>');
      ctx.announce(msg.slice(0, 240));
      return done('Announcement sent to all online players.');
    }
    default:
      return deny(`Unknown GM command "/${cmd.slice(0, 24)}". Type /help for the list.`);
  }
}

export { PETS, MOUNTS, FASHION_SETS, _xpForLevel, findInstance, hashPassword, worldJson };
