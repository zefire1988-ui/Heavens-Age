import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { activeEvent, eventWindow, eventKey, recentFinishedEvents, EVENTS, EVENT_PRIZES, EVENT_PRIZE_OMEGA } from '../shared/events';

const extra = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/data/generated/quests_extra.json'), 'utf8')) as { main: any[][]; side: any[] };

test('quest content: 2000 main story quests in 9 continent chains and 400 side quests', () => {
  assert.equal(extra.main.length, 9);
  const totalMain = extra.main.reduce((a, c) => a + c.length, 0);
  assert.equal(totalMain, 2000);
  assert.equal(extra.side.length, 400);
  const ids = new Set<string>();
  for (let c = 0; c < 9; c++) {
    const chain = extra.main[c];
    assert.ok(chain.length >= 200, `continent ${c} chain is long`);
    assert.equal(chain[0].continent, c);
    assert.equal(chain[chain.length - 1].continent, c);
    // The chain ends on that continent's dungeon and citadel story (boss/dungeon steps at the end).
    const tail = chain.slice(-6).map((q) => q.kind);
    assert.ok(tail.includes('dungeon') || tail.includes('boss'), `continent ${c} ends on a dungeon/boss step`);
    assert.ok(chain[chain.length - 1].minLevel <= 200);
    for (const q of chain) {
      assert.ok(q.id && q.title && q.desc && q.count >= 1);
      assert.ok(!ids.has(q.id), 'quest ids are unique'); ids.add(q.id);
    }
  }
  const perCont = new Array(9).fill(0);
  for (const q of extra.side) { assert.ok(!ids.has(q.id)); ids.add(q.id); assert.ok(q.continent >= 0 && q.continent <= 8); perCont[q.continent]++; }
  for (let c = 0; c < 9; c++) assert.ok(perCont[c] >= 20, `side quests are spread on continent ${c}`);
});

test('holiday events rotate with the real calendar', () => {
  const at = (y: number, m: number, d: number) => activeEvent(new Date(Date.UTC(y, m - 1, d, 12)));
  assert.equal(at(2026, 12, 23)?.id, 'winter');
  assert.equal(at(2026, 12, 31)?.id, 'newyear');
  assert.equal(at(2027, 1, 2)?.id, 'newyear');
  assert.equal(at(2027, 2, 10)?.id, 'valentine');
  assert.equal(at(2027, 4, 1)?.id, 'spring');
  assert.equal(at(2027, 7, 1)?.id, 'summer');
  assert.equal(at(2027,7, 15)?.id, 'midyear');
  assert.equal(at(2027, 10, 28)?.id, 'halloween');
  assert.equal(at(2027, 12, 20)?.id, 'winter');
  assert.equal(at(2027, 5, 12)?.id, 'founders');
  assert.equal(at(2027, 9, 25)?.id, 'harvest');
  assert.equal(at(2027, 11, 15)?.id, 'firstfrost');
  assert.equal(at(2027, 5, 25)?.id, 'founders');
  // Every event has its own look, contest and quest.
  assert.equal(EVENTS.length, 11);
  const looks = new Set(EVENTS.map((e) => `${e.icon}|${e.palette.join(',')}`));
  assert.equal(looks.size, 11);
  const contests = new Set(EVENTS.map((e) => e.contest.metric));
  assert.ok(contests.size >= 2);
  for (const e of EVENTS) { assert.ok(e.contest.name && e.contest.desc && e.quest.title && e.quest.desc && e.boss); }
  const w = eventWindow(EVENTS.find((e) => e.id === 'winter')!, new Date(Date.UTC(2026, 11, 23)));
  assert.ok(w.start.getTime() < Date.UTC(2026, 11, 23) && w.end.getTime() > Date.UTC(2026, 11, 23));
  assert.ok(eventKey(EVENTS[0], new Date()).length > 3);
  assert.ok(Array.isArray(recentFinishedEvents(new Date())));
});

test('holiday contest prizes: premium item, $1 coupon, 20,000,000,000 Omega Coins', () => {
  assert.equal(EVENT_PRIZES.length, 3);
  assert.equal(EVENT_PRIZES[0].rank, 1); assert.match(EVENT_PRIZES[0].desc, /premium market item/i);
  assert.equal(EVENT_PRIZES[1].rank, 2); assert.match(EVENT_PRIZES[1].desc, /\$1\.00 premium market coupon/i);
  assert.equal(EVENT_PRIZES[2].rank, 3); assert.match(EVENT_PRIZES[2].desc, /20,000,000,000 Omega Coins/);
  assert.equal(EVENT_PRIZE_OMEGA, 20_000_000_000n);
});
