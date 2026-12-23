// Server-side content tables loaded once from the generated JSON.
import fs from 'node:fs';
import path from 'node:path';
import type { ItemBase, QuestDef, SetDef } from '../shared/types';

const ROOT = process.cwd();
export function readGen(rel: string): any { return JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/generated', rel), 'utf8')); }

export const itemsJson = readGen('items.json');
export const worldJson = readGen('world.json');
export const monstersJson = readGen('monsters.json');
export const dungeonsJson = readGen('dungeons.json');
export const questsExtra = readGen('quests_extra.json') as { main: QuestDef[][]; side: QuestDef[] };

export const items = new Map<string, ItemBase>(itemsJson.items.map((i: ItemBase) => [i.id, i]));
export const sets = new Map<string, SetDef>(itemsJson.sets.map((s: SetDef) => [s.id, s]));
export const monstersById = new Map<string, any>(monstersJson.monsters.map((m: any) => [m.id, m]));
export const dungeonsById = new Map<string, any>(dungeonsJson.dungeons.map((d: any) => [d.id, d]));
export const bossesById = new Map<string, any>(worldJson.worldBosses.map((b: any) => [b.id, b]));
export const classicQuests = new Map<string, QuestDef>(worldJson.quests.map((q: QuestDef) => [q.id, q]));
export const mainQuests: QuestDef[][] = questsExtra.main;
export const sideQuests: QuestDef[] = questsExtra.side;
export const sideById = new Map<string, QuestDef>(sideQuests.map((q) => [q.id, q]));
export const continentNames: string[] = ['Vardfjell', 'Sylvanor', 'Mirefen', 'Solmara', 'Frostspine', 'Emberreach', 'Stormreach', "Sah'Rim", 'Aetheris'];
