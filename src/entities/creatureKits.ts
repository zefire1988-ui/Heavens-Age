// Dispatcher for the redesigned 4K creature rigs. One Kit per body plan builds the detailed geometry; the
// shared material set comes from the habitat family + body plan (see shared/monsterLook.ts).
import {
  Kit, makeKitMats, type KitMats, type MonsterFamily, type MonsterBody
} from './creatureKitBase';
import { isMonsterBody, monsterFamilyFor, monsterFamilyForBoss } from '../../shared/monsterLook';
import { buildHumanoid } from './creatureKitsA';
import { buildQuad, buildFlyer } from './creatureKitsB';
import { buildElemental, buildGolem, buildInsect, buildSerpent } from './creatureKitsC';

export interface CreatureSpec {
  body: string; parts: string[]; palette: number[]; scale: number;
  family?: MonsterFamily; role?: string; continent?: number; habitat?: string;
}

export function resolveFamily(spec: CreatureSpec): MonsterFamily {
  if (spec.family) return spec.family;
  if (spec.habitat) return monsterFamilyFor(spec.continent ?? 0, spec.habitat);
  return monsterFamilyForBoss(spec.continent ?? 0, spec.palette);
}

export function buildCreatureRig(spec: CreatureSpec, matsOverride?: KitMats): { group: import('three').Group; height: number; floats: boolean; baseY: number; family: MonsterFamily; body: MonsterBody } {
  const body: MonsterBody = isMonsterBody(spec.body) ? spec.body : 'quad';
  const family = resolveFamily(spec);
  const mats = matsOverride ?? makeKitMats(spec.palette, family, body);
  const K = new Kit(mats, family, body, new Set(spec.parts), spec.role ?? 'beast', spec.palette, spec.scale);
  switch (body) {
    case 'biped': buildHumanoid(K, false); break;
    case 'undead': buildHumanoid(K, true); break;
    case 'quad': buildQuad(K); break;
    case 'flyer': buildFlyer(K); break;
    case 'serpent': buildSerpent(K); break;
    case 'golem': buildGolem(K); break;
    case 'elemental': buildElemental(K); break;
    case 'insect': buildInsect(K); break;
  }
  const r = K.finish();
  return { ...r, family, body };
}
