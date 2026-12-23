// Pure progression rules: XP, levels, job changes, restat rules and rebirth.
import type { PlayerSave } from '../../shared/types';
import {
  LEVEL_CAP, REBIRTH_LEVEL, REBIRTH_STAT_BONUS, REBIRTH_XP_BONUS, ATTR_POINTS_PER_LEVEL, EMPTY_ATTRS,
  levelFromXp, xpForLevel, clampXpForGates, jobGateFor, jobLine, jobFor, JOB_LINES, type AttrBlock
} from '../../shared/constants';

export interface XpResult { gained: number; levelsGained: number; newLevel: number; oldLevel: number; cappedAtGate: boolean; hitCap: boolean; }

export function addXp(save: PlayerSave, rawAmount: number): XpResult {
  const oldLevel = levelFromXp(save.xp);
  const pct = Math.round(REBIRTH_XP_BONUS * save.rebirths * 100);
  const amount = Math.max(0, Math.round((rawAmount * (100 + pct)) / 100));
  const before = save.xp;
  let target = save.xp + amount;
  if (target >= xpForLevel(LEVEL_CAP)) target = xpForLevel(LEVEL_CAP);
  const clamped = clampXpForGates(target, save.lineId, save.tier);
  save.xp = clamped;
  const newLevel = levelFromXp(save.xp);
  const levelsGained = Math.max(0, newLevel - oldLevel);
  if (levelsGained > 0) save.attrPoints += levelsGained * ATTR_POINTS_PER_LEVEL;
  return {
    gained: save.xp - before, levelsGained, newLevel, oldLevel,
    cappedAtGate: clamped < target, hitCap: save.xp >= xpForLevel(LEVEL_CAP)
  };
}

export function jobGate(save: PlayerSave): 'choose' | 'advance1' | 'advance2' | null {
  return jobGateFor(levelFromXp(save.xp), save.lineId, save.tier);
}
export function levelOf(save: PlayerSave): number { return levelFromXp(save.xp); }

/** Restat is only permitted when a Job Change is pending, or when a Rebirth is available. The caller must also require the player to be at a Job Master. */
export function canRestatNow(save: PlayerSave): { allowed: boolean; reason: string } {
  const lvl = levelOf(save);
  if (!save.lineId && lvl >= 15) return { allowed: true, reason: 'Job change available' };
  if (save.lineId && save.tier === 0 && lvl >= 60) return { allowed: true, reason: 'Job advancement available' };
  if (save.lineId && save.tier === 1 && lvl >= 150) return { allowed: true, reason: 'Final job change available' };
  if (lvl >= REBIRTH_LEVEL) return { allowed: true, reason: 'Rebirth available' };
  return { allowed: false, reason: 'You can only restat at a Job Master during a Job Change or Rebirth.' };
}

export function spentAttrPoints(attrs: AttrBlock): number {
  return attrs.might + attrs.agi + attrs.int + attrs.vit + attrs.spr;
}

/** Resets all attribute points. The caller must check canRestatNow() and that the player is at a Job Master. */
export function restatAttributes(save: PlayerSave): boolean {
  const spent = spentAttrPoints(save.attrs);
  save.attrPoints += spent;
  save.attrs = { ...EMPTY_ATTRS };
  return true;
}

export function allocateAttr(save: PlayerSave, key: keyof AttrBlock): boolean {
  if (save.attrPoints <= 0) return false;
  if (!(key in save.attrs)) return false;
  save.attrs[key]++;
  save.attrPoints--;
  return true;
}

export interface JobChangeResult { ok: boolean; reason?: string; event?: 'chosen' | 'advanced' | 'ascended'; newJobId?: string; lineId?: string; tier?: number; }

/** First job choice at level 15. One-way for this save. */
export function chooseJob(save: PlayerSave, lineId: string): JobChangeResult {
  const lvl = levelOf(save);
  if (save.lineId) return { ok: false, reason: 'You already chose your path.' };
  if (lvl < 15) return { ok: false, reason: 'You reach level 15 before choosing a job.' };
  const line = JOB_LINES.find((l) => l.id === lineId);
  if (!line) return { ok: false, reason: 'Unknown job.' };
  save.lineId = lineId;
  save.tier = 0;
  return { ok: true, event: 'chosen', newJobId: line.tiers[0].id, lineId, tier: 0 };
}

/** Advance to the level 60 or level 150 job. */
export function advanceJob(save: PlayerSave): JobChangeResult {
  const lvl = levelOf(save);
  if (!save.lineId) return { ok: false, reason: 'Choose a first job at level 15.' };
  const line = jobLine(save.lineId);
  if (!line) return { ok: false, reason: 'Unknown job line.' };
  if (save.tier === 0) {
    if (lvl < 60) return { ok: false, reason: 'You reach level 60 before this job change.' };
    save.tier = 1;
    return { ok: true, event: 'advanced', newJobId: line.tiers[1].id, lineId: line.id, tier: 1 };
  }
  if (save.tier === 1) {
    if (lvl < 150) return { ok: false, reason: 'You reach level 150 before this job change.' };
    save.tier = 2;
    return { ok: true, event: 'ascended', newJobId: line.tiers[2].id, lineId: line.id, tier: 2 };
  }
  return { ok: false, reason: 'You already reached the final form of your job.' };
}

export function canRebirth(save: PlayerSave): boolean {
  return levelOf(save) >= REBIRTH_LEVEL;
}
export function rebirthBonusPercent(count: number): number {
  return Math.round(count * REBIRTH_STAT_BONUS * 100);
}

/** Rebirth at level 100+: level and XP reset to 1 / 0, job and gear stay, attributes are refunded, permanent bonuses apply. */
export function performRebirth(save: PlayerSave): { ok: boolean; reason?: string; rebirths?: number } {
  if (!canRebirth(save)) return { ok: false, reason: `You reach level ${REBIRTH_LEVEL} before you can rebirth.` };
  save.rebirths++;
  save.xp = 0;
  const spent = spentAttrPoints(save.attrs);
  save.attrPoints += spent;
  save.attrs = { ...EMPTY_ATTRS };
  return { ok: true, rebirths: save.rebirths };
}

export function currentJob(save: PlayerSave) {
  return jobFor(save.lineId, save.tier);
}

export function nextJobChangeInfo(save: PlayerSave): { kind: 'none' | 'choose' | 'advance' | 'ascend' | 'wait'; text: string; levelNeeded: number } {
  const lvl = levelOf(save);
  if (!save.lineId) {
    return lvl >= 15 ? { kind: 'choose', text: 'Choose your first job', levelNeeded: 15 } : { kind: 'wait', text: `First job choice at level 15`, levelNeeded: 15 };
  }
  const line = jobLine(save.lineId);
  if (!line) return { kind: 'none', text: '', levelNeeded: 0 };
  if (save.tier === 0) return lvl >= 60 ? { kind: 'advance', text: `Advance to ${line.tiers[1].name}`, levelNeeded: 60 } : { kind: 'wait', text: `${line.tiers[1].name} at level 60`, levelNeeded: 60 };
  if (save.tier === 1) return lvl >= 150 ? { kind: 'ascend', text: `Ascend to ${line.tiers[2].name}`, levelNeeded: 150 } : { kind: 'wait', text: `${line.tiers[2].name} at level 150`, levelNeeded: 150 };
  return { kind: 'none', text: 'Final job form reached', levelNeeded: 0 };
}
