// Generates the long-form quest content: 2000 main story quests (a chain per continent) and 400 side quests.
// Run with: npx tsx scripts/generate-quests.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTINENTS } from '../shared/constants';
import { xpRewardForLevel } from '../shared/formulas';
import type { QuestDef } from '../shared/types';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/generated');
const read = (f: string): any => JSON.parse(readFileSync(resolve(DIR, f), 'utf8'));
const monsters = read('monsters.json').monsters as { id: string; name: string; continent: number; level: number }[];
const dungeons = read('dungeons.json').dungeons as { id: string; name: string; continent: number; level: number; theme: string; boss: { name: string } }[];
const world = read('world.json');
const bosses = world.worldBosses as { id: string; name: string; continent: number; level: number }[];
const towns = world.towns as { id: string; name: string; continent: number; capital: boolean }[];

const MAIN_TOTAL = 2000, SIDE_TOTAL = 400;
const main: QuestDef[][] = [];
const side: QuestDef[] = [];

function rngFor(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Main chains: 222 per continent for continents 0-7, 223 for the first two to reach exactly 2000.
let remaining = MAIN_TOTAL;
for (let c = 0; c < 9; c++) {
  const n = 222 + (c < 2 ? 1 : 0);
  remaining -= n;
  const [lo, hi] = CONTINENTS[c].levels;
  const ms = monsters.filter((m) => m.continent === c);
  const ds = dungeons.filter((d) => d.continent === c);
  const bs = bosses.filter((b) => b.continent === c);
  const cap = towns.find((t) => t.continent === c && t.capital)!;
  const names = ms.map((m) => m.name);
  const chain: QuestDef[] = [];
  const rnd = rngFor(0x51a7 + c * 977);
  for (let i = 0; i < n; i++) {
    const id = `mq_${c}_${i}`;
    const prev = i > 0 ? `mq_${c}_${i - 1}` : undefined;
    const next = i < n - 1 ? `mq_${c}_${i + 1}` : undefined;
    const minLevel = Math.max(1, lo + Math.floor((i / n) * (hi - lo)));
    const xp = Math.max(40, Math.round(xpRewardForLevel(minLevel) * 0.42));
    const coins = Math.round(90 + minLevel * 16);
    const isFinale = i === n - 1;
    const isActEnd = !isFinale && (i + 1) % 37 === 0;
    let q: QuestDef;
    if (isFinale) {
      const d = ds[ds.length - 1];
      q = { id, title: `The ${cap.name} Covenant`, desc: `Complete the story of ${CONTINENTS[c].name}: defeat ${d.boss.name} in ${d.name} and return to the citadel of ${cap.name}.`, kind: 'dungeon', target: d.id, count: 1, minLevel: hi, continent: c, xp: xp * 6, coins: coins * 6, next: undefined };
    } else if (isActEnd) {
      const d = ds[(Math.floor(i / 37)) % ds.length];
      q = { id, title: `Act ${Math.floor(i / 37) + 1}: ${d.theme}`, desc: `Clear ${d.name} and break the hold of ${d.boss.name} over ${CONTINENTS[c].name}.`, kind: 'dungeon', target: d.id, count: 1, minLevel, continent: c, xp: Math.round(xp * 3.2), coins: coins * 3, next };
    } else if (i % 9 === 4 && bs.length) {
      const b = bs[i % bs.length];
      q = { id, title: `${b.name} Must Fall`, desc: `Hunt the world boss ${b.name} in ${CONTINENTS[c].name} as the chain demands.`, kind: 'boss', target: b.id, count: 1, minLevel, continent: c, xp: Math.round(xp * 2.2), coins: coins * 2, next };
    } else if (i % 9 === 7 && ds.length) {
      const d = ds[i % ds.length];
      q = { id, title: `Echoes of ${d.theme}`, desc: `Enter ${d.name} and defeat its boss ${d.boss.name}.`, kind: 'dungeon', target: d.id, count: 1, minLevel, continent: c, xp: Math.round(xp * 2.4), coins: coins * 2, next };
    } else {
      const m = ms[Math.floor(rnd() * ms.length)] ?? ms[0];
      const count = 4 + (i % 5);
      const title = ['Clear the Path', 'Shadow Over ' + CONTINENTS[c].name, 'Hunt: ' + m.name, 'The Long Road', 'Oath of the Chain'][i % 5] + ` ${i + 1}`;
      q = { id, title, desc: `Defeat ${count} ${m.name} in ${CONTINENTS[c].name}.`, kind: 'kill', target: m.id, count, minLevel, continent: c, xp, coins, next };
    }
    if (prev) (q as any).prev = prev;
    chain.push(q);
  }
  main.push(chain);
}

// Side quests: 400 spread across the world (44 each for continents 0-3, 45 for 4-7, 44 for 8 → 400).
const sideCounts = [44, 44, 44, 44, 45, 45, 45, 45, 44];
for (let c = 0; c < 9; c++) {
  const [lo, hi] = CONTINENTS[c].levels;
  const ms = monsters.filter((m) => m.continent === c);
  const ds = dungeons.filter((d) => d.continent === c);
  const bs = bosses.filter((b) => b.continent === c);
  const rnd = rngFor(0x7de + c * 131);
  for (let j = 0; j < sideCounts[c]; j++) {
    const id = `sq_${c}_${j}`;
    const minLevel = Math.max(1, lo + Math.floor(rnd() * (hi - lo)));
    const xp = Math.max(60, Math.round(xpRewardForLevel(minLevel) * 0.8));
    const coins = Math.round(160 + minLevel * 26);
    const roll = rnd();
    if (roll < 0.62) {
      const m = ms[Math.floor(rnd() * ms.length)];
      const count = 3 + Math.floor(rnd() * 5);
      side.push({ id, title: `Side Tale ${side.length + 1}: ${m.name} Trouble`, desc: `A local asks you to thin the ${m.name} near the road: defeat ${count}.`, kind: 'kill', target: m.id, count, minLevel, continent: c, xp, coins });
    } else if (roll < 0.78 && bs.length) {
      const b = bs[Math.floor(rnd() * bs.length)];
      side.push({ id, title: `Side Tale ${side.length + 1}: Bounty on ${b.name}`, desc: `Slay the world boss ${b.name}.`, kind: 'boss', target: b.id, count: 1, minLevel, continent: c, xp: xp * 2, coins: coins * 2 });
    } else if (roll < 0.9 && ds.length) {
      const d = ds[Math.floor(rnd() * ds.length)];
      side.push({ id, title: `Side Tale ${side.length + 1}: ${d.theme}`, desc: `Clear ${d.name}.`, kind: 'dungeon', target: d.id, count: 1, minLevel, continent: c, xp: xp * 2, coins: coins * 2 });
    } else {
      side.push({ id, title: `Side Tale ${side.length + 1}: Temper the Blade`, desc: `Temper any gear or accessory at a Forge Master.`, kind: 'upgrade', target: 'any', count: 1, minLevel, continent: c, xp, coins });
    }
  }
}

writeFileSync(resolve(DIR, 'quests_extra.json'), JSON.stringify({ main, side }));
const mainCount = main.reduce((a, b) => a + b.length, 0);
console.log(`wrote quests_extra.json: main=${mainCount} side=${side.length} remainingMain=${remaining}`);
if (mainCount !== MAIN_TOTAL || side.length !== SIDE_TOTAL) throw new Error('quest counts wrong');
