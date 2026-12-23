// Balance simulator: estimates how many on-level kills (ignoring quest XP and gear upgrades) each milestone takes.
// Run with: npm run balance
import { addXp, chooseJob, advanceJob, performRebirth, levelOf } from '../src/systems/progression';
import { newSave } from '../src/systems/save';
import { xpForLevel, xpToNext, LEVEL_CAP, REBIRTH_LEVEL } from '../shared/constants';
import { xpRewardForLevel } from '../shared/formulas';
import fs from 'node:fs';
import path from 'node:path';

const world = JSON.parse(fs.readFileSync(path.resolve('src/data/generated/world.json'), 'utf8'));
const questXpAt = (from: number, to: number): number => world.quests.filter((q: any) => q.minLevel >= from && q.minLevel <= to).reduce((a: number, q: any) => a + q.xp, 0);

function grindTo(save: any, target: number): { kills: number; from: number } {
  const from = levelOf(save); let kills = 0; let guard = 0;
  while (levelOf(save) < target && guard++ < 20_000_000) {
    addXp(save, xpRewardForLevel(Math.max(1, levelOf(save))));
    kills++;
  }
  return { kills, from };
}
function report(save: any, label: string, target: number, kills: number, from: number): void {
  const lvl = levelOf(save);
  const qXp = questXpAt(from, lvl);
  const eq = Math.round(qXp / Math.max(1, xpRewardForLevel(Math.max(1, lvl - 2))));
  console.log(`${label.padEnd(26)} Lv ${String(from).padStart(3)} → ${String(lvl).padStart(3)}  kills: ${String(kills).padStart(8)}  quest kill-equivalents: ${String(eq).padStart(6)}  mult: ×${(1 + save.rebirths * 0.08).toFixed(2)}${lvl < target ? '  [BLOCKED]' : ''}`);
}

const save = newSave('Sim');
let r = grindTo(save, 15); report(save, 'Start → first job', 15, r.kills, r.from);
console.log('  choose job at level 15:', chooseJob(save, 'mercenary').ok);
r = grindTo(save, 60); report(save, 'First job → advance', 60, r.kills, r.from);
advanceJob(save);
r = grindTo(save, 100); report(save, 'Advance → Rebirth', 100, r.kills, r.from);
const rb = performRebirth(save);
console.log(`  Rebirth #${save.rebirths}: ok=${rb.ok}, level=${levelOf(save)}, xp=${save.xp}, bonus +5% stats / +8% XP per rebirth`);
r = grindTo(save, 150); report(save, 'Rebirth → final job', 150, r.kills, r.from);
advanceJob(save);
r = grindTo(save, 200); report(save, 'Final job → level cap', 200, r.kills, r.from);
addXp(save, 10 ** 15);
console.log(`  cap check: level=${levelOf(save)} (cap ${LEVEL_CAP}), xp at cap=${save.xp.toLocaleString()}, xpToNext(200)=${xpToNext(200)}`);
console.log(`  XP totals: to 100 = ${xpForLevel(REBIRTH_LEVEL).toLocaleString()}, to 150 = ${xpForLevel(150).toLocaleString()}, to 200 = ${xpForLevel(LEVEL_CAP).toLocaleString()}`);
console.log(`  Sample kill XP: Lv 1 = ${xpRewardForLevel(1)}, Lv 15 = ${xpRewardForLevel(15)}, Lv 50 = ${xpRewardForLevel(50)}, Lv 100 = ${xpRewardForLevel(100)}, Lv 199 = ${xpRewardForLevel(199)}`);
void LEVEL_CAP;
