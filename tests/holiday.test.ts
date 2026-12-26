// Rotating holiday events + holiday bosses tests.
// 1. Calendar: 11 events cover the year, rotations by real date, one live at a time, own dates/name/colours/boss.
// 2. Boss catalogue: one original boss per event, each with own attacks, weak point, seasonal drop and loot.
// 3. Meshes: every boss builds on the monster rig in code (body, limbs, glowing weak mesh), clones and stays inside a triangle budget.
// 4. Server: eventStatus serves the schedule and boss info; contest scoring and prize claims stay server-side (1st item, 2nd $1, 3rd 20B).
// 5. Wiring: client uses the server schedule, spawns the boss, opens the weak point, drops the trophy; Holiday Handler panel shows it all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'ha-holiday-'));
process.env.HEAVENS_AGE_DATA_DIR = tmp;
delete process.env.DATABASE_PATH;
delete process.env.HEAVENS_AGE_DB;

import { EVENTS, activeEvent, isEventLive, nextEvent, eventWindow, eventKey, eventDatesLabel, eventsInCalendarOrder, fmtTimeLeft, EVENT_PRIZES, EVENT_PRIZE_OMEGA, recentFinishedEvents } from '../shared/events';
import { HOLIDAY_BOSSES, holidayBossById, holidayBossForEvent, holidayBossStats, holidayBossesConsistent, WEAK_MULT, WEAK_OPEN_SECONDS, type HolidayBossDef } from '../shared/holidayBosses';
import { getHolidayTemplate } from '../src/entities/holidayBosses';
import { cloneCreature } from '../src/entities/creatures';

const itemsJson = JSON.parse(readFileSync(path.join(process.cwd(), 'src/data/generated/items.json'), 'utf8'));
const itemsById = new Map<string, any>(itemsJson.items.map((i: any) => [i.id, i]));

test('calendar: 11 events follow the real calendar and rotate on their own', () => {
  assert.equal(EVENTS.length, 11);
  const ids = EVENTS.map((e) => e.id);
  for (const need of ['winter', 'newyear', 'spring', 'summer', 'harvest', 'valentine', 'halloween', 'founders', 'midyear', 'starlight', 'firstfrost']) assert.ok(ids.includes(need), `missing event ${need}`);
  assert.equal(new Set(ids).size, EVENTS.length, 'event ids are unique');
  assert.equal(new Set(EVENTS.map((e) => e.name)).size, EVENTS.length, 'event names are unique');
  assert.equal(new Set(EVENTS.map((e) => e.palette.join(','))).size, EVENTS.length, 'event colours are unique');
  assert.equal(new Set(EVENTS.map((e) => e.icon)).size, EVENTS.length, 'event icons are unique');
  assert.equal(eventsInCalendarOrder().length, EVENTS.length);
  const at = (y: number, m: number, d: number) => activeEvent(new Date(Date.UTC(y, m - 1, d, 12)));
  assert.equal(at(2026, 12, 20)?.id, 'winter', 'winter holidays');
  assert.equal(at(2026, 12, 31)?.id, 'newyear', 'new year');
  assert.equal(at(2027, 1, 3)?.id, 'newyear');
  assert.equal(at(2027, 2, 10)?.id, 'valentine');
  assert.equal(at(2027, 4, 1)?.id, 'spring');
  assert.equal(at(2027, 5, 12)?.id, 'founders');
  assert.equal(at(2027, 7, 1)?.id, 'summer');
  assert.equal(at(2027, 7, 18)?.id, 'midyear');
  assert.equal(at(2027, 8, 12)?.id, 'starlight');
  assert.equal(at(2027, 9, 25)?.id, 'harvest', 'autumn harvest');
  assert.equal(at(2027, 10, 28)?.id, 'halloween');
  assert.equal(at(2027, 11, 15)?.id, 'firstfrost');
  assert.equal(at(2027, 5, 25)?.id, 'founders', 'gaps are filled by the running event');
  assert.equal(at(2027, 9, 15)?.id, 'starlight', 'before the harvest');
  // The harvest event is the autumn one and the events touch every month of the year.
  for (let m = 1; m <= 12; m++) {
    const touched = EVENTS.some((e) => {
      const s = e.start[0] * 100 + e.start[1], en = e.end[0] * 100 + e.end[1], lo = m * 100 + 1, hi = m * 100 + 31;
      return s <= en ? s <= hi && en >= lo : (s <= hi || en >= lo);
    });
    assert.ok(touched, `month ${m} has at least one live event day`);
  }
  // Autumn harvest window is in autumn (Sep/Oct).
  const harvest = EVENTS.find((e) => e.id === 'harvest')!;
  assert.ok(harvest.start[0] === 9 && harvest.end[0] === 10);
  assert.match(eventDatesLabel(harvest), /Sep 22 - Oct 24/);
});

test('calendar: one event live on every day of three years', () => {
  let liveDays = 0; let totalDays = 0;
  for (let y = 2026; y <= 2028; y++) {
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 31; d++) {
        const date = new Date(Date.UTC(y, m - 1, d, 12));
        if (date.getUTCMonth() !== m - 1) continue;
        totalDays++;
        const live = EVENTS.filter((e) => isEventLive(e, date));
        assert.equal(live.length, 1, `exactly one event on ${date.toISOString().slice(0, 10)}: ${live.map((e) => e.id).join(',') || 'none'}`);
        const act = activeEvent(date);
        assert.equal(act?.id ?? null, live[0]?.id ?? null);
        if (act) liveDays++;
        // every event that is live reports its own window around this date and time left > 0
        if (act) {
          const w = eventWindow(act, date);
          assert.ok(w.start.getTime() <= date.getTime() && w.end.getTime() >= date.getTime(), `${act.id} window`);
          assert.match(fmtTimeLeft(w.end.getTime() - date.getTime()), /left/);
        }
      }
    }
  }
  assert.equal(liveDays, totalDays, 'no free days in the calendar');
});

test('calendar: nextEvent points at the next window and wraps across New Year', () => {
  const nx = nextEvent(new Date(Date.UTC(2027, 4, 1, 12)));
  assert.equal(nx?.def.id, 'founders');
  assert.ok(nx && nx.inMs > 0);
  const wy = nextEvent(new Date(Date.UTC(2027, 11, 1, 12)));
  assert.equal(wy?.def.id, 'winter');
  const ny = nextEvent(new Date(Date.UTC(2027, 11, 20, 12)));
  assert.equal(ny?.def.id, 'newyear', 'jumps over the year line');
  assert.ok(ny && ny.start.getUTCFullYear() === 2027);
});

test('boss catalogue: one original holiday boss per event with own attacks, weak point and seasonal drop', () => {
  assert.equal(HOLIDAY_BOSSES.length, EVENTS.length);
  assert.equal(holidayBossesConsistent(), true, 'events and bosses match 1:1');
  assert.equal(new Set(HOLIDAY_BOSSES.map((b) => b.id)).size, HOLIDAY_BOSSES.length);
  assert.equal(new Set(HOLIDAY_BOSSES.map((b) => b.name)).size, HOLIDAY_BOSSES.length);
  assert.equal(new Set(HOLIDAY_BOSSES.map((b) => b.kit)).size, HOLIDAY_BOSSES.length, 'every boss has its own model kit');
  assert.equal(new Set(HOLIDAY_BOSSES.map((b) => b.palette.join(','))).size, HOLIDAY_BOSSES.length);
  assert.equal(new Set(HOLIDAY_BOSSES.map((b) => b.drop.baseId)).size, HOLIDAY_BOSSES.length);
  const allowedKinds = new Set(['melee', 'burst', 'ring', 'line', 'cone']);
  for (const b of HOLIDAY_BOSSES) {
    assert.ok(b.name.length > 6 && b.title.length > 15 && b.desc.length > 30, `${b.id}: has a name, a look line and a fight description`);
    assert.ok(b.scale >= 2 && b.scale <= 3, `${b.id}: boss scale`);
    assert.ok(b.hp >= 8000 && b.atk >= 50 && b.level >= 10, `${b.id}: real boss stats`);
    assert.ok(b.abilities.length >= 3 && b.abilities.length <= 4, `${b.id}: 3-4 attacks`);
    assert.equal(new Set(b.abilities.map((a) => a.name)).size, b.abilities.length, `${b.id}: attack names are unique`);
    assert.equal(new Set(b.abilities.map((a) => a.kind)).size, b.abilities.length, `${b.id}: attack kinds are varied`);
    for (const a of b.abilities) { assert.ok(allowedKinds.has(a.kind), `${b.id}: kind ${a.kind}`); assert.ok(a.pct >= 1 && a.cd >= 3 && a.range >= 1 && a.radius >= 1, `${a.name} numbers`); }
    assert.ok(b.weak.name.length > 2 && b.weak.desc.length > 20, `${b.id}: weak point has a name and a hint`);
    assert.ok(b.weak.mult >= WEAK_MULT - 0.01 && WEAK_OPEN_SECONDS >= 3, 'weak point multiplier and open window');
    const it = itemsById.get(b.drop.baseId);
    assert.ok(it, `${b.id}: drop item ${b.drop.baseId} exists in items.json`);
    assert.equal(it.kind, 'trophy', `${b.id}: drop is a trophy`);
    assert.equal(it.name, b.drop.name, `${b.id}: drop item name matches the boss table`);
    assert.match(it.desc, /trophy/i);
    assert.ok(b.loot.some((l) => l.baseId === 'coins'), `${b.id}: drops coins`);
    assert.ok(b.loot.some((l) => l.baseId.startsWith('stone_')), `${b.id}: drops forge stones`);
  }
  // Attack names do not repeat across bosses: every boss fights differently.
  const allAttacks = HOLIDAY_BOSSES.flatMap((b) => b.abilities.map((a) => a.name));
  assert.equal(new Set(allAttacks).size, allAttacks.length, 'attack names are unique across all bosses');
  assert.equal(holidayBossForEvent('winter')?.name, 'Frostmane, the Ice-Antler Stag');
  assert.equal(holidayBossForEvent('harvest')?.name, 'Cornucopia, the Straw-Hat Scarecrow');
  assert.equal(holidayBossById('hb_winter')?.kit, 'stag');
  assert.equal(holidayBossForEvent('nope'), null);
  // Stats scale up by continent like world bosses.
  const s0 = holidayBossStats(HOLIDAY_BOSSES[0], 0), s4 = holidayBossStats(HOLIDAY_BOSSES[0], 4);
  assert.ok(s4.level > s0.level && s4.hp > s0.hp && s4.atk > s0.atk && s4.xp > s0.xp);
  assert.equal(holidayBossStats(HOLIDAY_BOSSES[0], 0).hp, HOLIDAY_BOSSES[0].hp);
});

test('boss meshes: every boss builds on the monster rig with limbs, a glowing weak mesh and a low triangle count', () => {
  const tri = (tpl: { group: THREE.Group }): number => {
    let n = 0;
    tpl.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const g = m.geometry as THREE.BufferGeometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    return n;
  };
  for (const b of HOLIDAY_BOSSES) {
    const tpl = getHolidayTemplate(b);
    assert.equal(getHolidayTemplate(b), tpl, `${b.id}: template is cached (same geometry and materials on respawn)`);
    let meshes = 0, hasWeak = false, mats = new Set<THREE.Material>();
    tpl.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { meshes++; mats.add(m.material as THREE.Material); if (o.name === 'weak') hasWeak = true; } });
    assert.ok(meshes >= 14, `${b.id}: ${meshes} meshes (needs enough detail to look good)`);
    assert.ok(mats.size <= 9, `${b.id}: shares materials (${mats.size})`);
    assert.ok(hasWeak, `${b.id}: has a glowing "weak" mesh`);
    assert.ok(tpl.body && tpl.body !== tpl.group, `${b.id}: has a body node`);
    assert.ok(tpl.legs.length + tpl.arms.length + tpl.wings.length + (tpl.tail ? 1 : 0) >= 1, `${b.id}: has animated parts (legs, arms, wings or tail)`);
    const weak = tpl.group.getObjectByName('weak') as THREE.Mesh;
    const wm = weak.material as THREE.MeshStandardMaterial;
    assert.ok(wm.emissive && wm.emissiveIntensity > 1, `${b.id}: weak point glows`);
    const tris = tri(tpl);
    assert.ok(tris > 300 && tris < 9000, `${b.id}: ${tris} triangles`);
    const clone = cloneCreature(tpl);
    assert.ok(clone.group.getObjectByName('weak'), `${b.id}: clone keeps the weak point`);
    assert.equal(clone.legs.length, tpl.legs.length);
    assert.equal(clone.arms.length, tpl.arms.length);
    assert.ok(clone.height >= 2.5 && clone.height <= 4.5, `${b.id}: height ${clone.height}`);
  }
});

test('server: contest score comes from validated events; top three claim 1st item, 2nd $1 coupon, 3rd 20B Omega Coins, once', async () => {
  const db = await import('../server/db');
  const ev = await import('../server/events');
  const quests = await import('../server/quests');
  const { guard } = await import('../server/guard');
  const saveOf = (coins = '100'): any => ({ coins, name: 'Tester', pets: [], mounts: [], fashions: [], quests: { active: {}, completed: [] }, questExt: { walletCents: 0 }, inventory: [], equipment: {}, bank: [] });
  const a1 = db.createAccount('hol_p1', 'secret-pass-1', null), a2 = db.createAccount('hol_p2', 'secret-pass-1', null), a3 = db.createAccount('hol_p3', 'secret-pass-1', null), a4 = db.createAccount('hol_p4', 'secret-pass-1', null);
  // Contest points only come in through the server score function (called from validated quest events), never from a client claim.
  for (let i = 0; i < 5; i++) ev.addEventScore(a1.id, 'Champ', 'kill');
  for (let i = 0; i < 3; i++) ev.addEventScore(a2.id, 'Runner', 'kill');
  ev.addEventScore(a3.id, 'Third', 'kill');
  ev.addEventScore(a4.id, 'Fourth', 'kill'); // same score as a3 but later, so a3 keeps 3rd
  const live = activeEvent(new Date())!;
  const key = eventKey(live, new Date());
  const after = new Date(eventWindow(live).end.getTime() + 24 * 3600 * 1000);
  // A running event cannot be claimed.
  const tooEarly = ev.claimEventPrize(saveOf(), a1.id, 'hol_p1', key, new Date());
  assert.equal(tooEarly.ok, false);
  assert.match(tooEarly.message, /still running|unknown/i);
  // Someone outside the top three gets nothing.
  const noPrize = ev.claimEventPrize(saveOf(), a4.id, 'hol_p4', key, after);
  assert.equal(noPrize.ok, false);
  assert.match(noPrize.message, /did not place/i);
  // 1st: one premium market item (pet, mount or fashion).
  const s1 = saveOf();
  const r1 = ev.claimEventPrize(s1, a1.id, 'hol_p1', key, after);
  assert.equal(r1.ok, true, r1.message);
  assert.match(r1.message, /1st place prize claimed/);
  assert.equal(s1.pets.length + s1.mounts.length + s1.fashions.length, 1, 'exactly one premium item granted');
  const again = ev.claimEventPrize(s1, a1.id, 'hol_p1', key, after);
  assert.equal(again.ok, false, 'no double claim');
  assert.match(again.message, /already claimed/i);
  // 2nd: $1.00 coupon as wallet credit (100 cents).
  const s2 = saveOf();
  const r2 = ev.claimEventPrize(s2, a2.id, 'hol_p2', key, after);
  assert.equal(r2.ok, true, r2.message);
  assert.match(r2.message, /2nd place prize claimed/);
  assert.equal(quests.ensureExt(s2).walletCents, 100);
  // 3rd: 20,000,000,000 Omega Coins.
  const s3 = saveOf('500');
  const r3 = ev.claimEventPrize(s3, a3.id, 'hol_p3', key, after);
  assert.equal(r3.ok, true, r3.message);
  assert.match(r3.message, /3rd place prize claimed/);
  assert.equal(BigInt(s3.coins), 500n + EVENT_PRIZE_OMEGA);
  assert.equal(EVENT_PRIZE_OMEGA, 20_000_000_000n);
  assert.equal(EVENT_PRIZES.length, 3);
  // An unknown event key can never be claimed.
  const bogus = ev.claimEventPrize(saveOf(), a1.id, 'hol_p1', 'not_a_real_event:1999', after);
  assert.equal(bogus.ok, false);
  // Titan Guard accepts every holiday boss loot id and refuses made-up items.
  for (const b of HOLIDAY_BOSSES) {
    assert.equal(guard.checkLoot('hol_loot_' + b.id, b.drop.baseId, 1).ok, true, `${b.drop.baseId} must be claimable loot`);
    assert.equal(guard.checkLoot('hol_loot_' + b.id, 'free_billion_coins', 1).ok, false, 'made-up items are refused');
  }
});

test('server: eventStatus serves the live event, its boss, the calendar and the next event', async () => {
  const db = await import('../server/db');
  const ev = await import('../server/events');
  const acc = db.createAccount('hol_status', 'secret-pass-1', null);
  const harvest = new Date(Date.UTC(2027, 8, 25, 12));
  const st = ev.eventStatus(acc.id, harvest);
  assert.equal(st.active?.id, 'harvest');
  assert.equal(st.active?.dates, 'Sep 22 - Oct 24');
  assert.equal(st.active?.bossId, 'hb_harvest');
  assert.equal(st.active?.boss.name, 'Cornucopia, the Straw-Hat Scarecrow');
  assert.equal(st.active?.boss.attacks.length, 3);
  assert.ok(st.active!.boss.weak.name.length > 2 && st.active!.boss.weak.mult >= 2);
  assert.equal(st.active?.boss.drop.baseId, 'hol_harvest_corn');
  assert.equal(st.schedule.length, 11);
  assert.equal(st.schedule.filter((s: any) => s.live).length, 1, 'exactly one live event in the schedule');
  assert.ok(st.schedule.every((s: any) => s.dates && s.boss && s.bossId));
  assert.equal(st.next?.id, 'halloween');
  assert.match(st.next!.boss, /Hollow/);
  assert.ok(st.next!.inMs > 0);
  // no free days: the day that used to be a gap is covered by founders, and the next event is still served.
  const gap = ev.eventStatus(acc.id, new Date(Date.UTC(2027, 4, 25, 12)));
  assert.equal(gap.active?.id, 'founders');
  assert.equal(gap.next?.id, 'summer');
  assert.equal(gap.schedule.filter((s: any) => s.live).length, 1);
  // winter holidays -> the frost stag with its ice antlers
  const win = ev.eventStatus(acc.id, new Date(Date.UTC(2026, 11, 20, 12)));
  assert.equal(win.active?.id, 'winter');
  assert.match(win.active!.boss.name, /Frostmane/);
  assert.match(win.active!.boss.title, /antler/i);
  // the server time and full schedule are part of the payload the client and the Holiday Handler read
  assert.ok(Math.abs(win.now - Date.UTC(2026, 11, 20, 12)) < 1000);
});

test('client wiring: server schedule drives the live event, boss spawn, weak point, seasonal drop and Holiday Handler panel', () => {
  const game = readFileSync(path.join(process.cwd(), 'src/core/game.ts'), 'utf8');
  assert.ok(game.includes("fetch('/api/events/status'"), 'client reads the live event from the server schedule');
  assert.ok(game.includes('refreshHoliday'), 'schedule refresh');
  assert.ok(game.includes('holidayBossForEvent'), 'boss comes from the live event');
  assert.ok(game.includes('getHolidayTemplate(hb)'), 'boss uses the cached holiday template');
  assert.ok(game.includes("kind: 'holiday', def: hb"), 'holiday boss mob');
  assert.ok(game.includes('mob.weakMesh'), 'weak mesh bound to the mob');
  assert.ok(game.includes('m.exposed = WEAK_OPEN_SECONDS'), 'big attacks open the weak point');
  assert.ok(game.includes('amount *= mob.special.def.weak.mult'), 'weak point hits take extra damage');
  assert.ok(game.includes('WEAK POINT!'), 'weak point hit feedback');
  assert.ok(game.includes("this.spawnDrop(hb.drop.baseId, 1") && game.includes("questEvent('boss', hb.id, 1)"), 'holiday kill drops the seasonal trophy and counts for the contest');
  assert.ok(game.includes("boss:damage"), 'shared boss HP relay still used for holiday bosses (kind worldboss)');
  const panels = readFileSync(path.join(process.cwd(), 'src/ui/panels.ts'), 'utf8');
  for (const s of ['Holiday Boss:', 'Weak point', 'Seasonal drop', 'Holiday Handler Prizes', 'Event Calendar', 'LIVE', 'prize', 'eventClaim']) assert.ok(panels.includes(s), `Holiday Handler panel shows ${s}`);
  assert.ok(panels.includes('eventDatesLabel') && panels.includes('holidayBossForEvent'), 'panel uses the shared dates and boss table');
  const server = readFileSync(path.join(process.cwd(), 'server/events.ts'), 'utf8');
  assert.ok(server.includes('holidayBossForEvent') && server.includes('bossId: act.boss'), 'server serves the boss of the live event');
  assert.ok(server.includes("guard.allowAction(accountName, 'event_claim'"), 'prize claim is guarded on the server');
  const guard = readFileSync(path.join(process.cwd(), 'server/guard.ts'), 'utf8');
  assert.ok(guard.includes('HOLIDAY_BOSSES') && guard.includes('b.drop.baseId'), 'Titan Guard loot pool includes the seasonal drops');
});
