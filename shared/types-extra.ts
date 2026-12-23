// Extra shared types used by constants (kept separate to avoid cycles).

export interface JobTierDef { id: string; name: string; minLevel: number; }
export interface JobLineDef {
  id: string;
  name: string;
  role: string;
  weapon: 'greatsword' | 'staff' | 'bow' | 'scepter' | 'orb';
  colors: { primary: number; trim: number; dark: number; cloth: number; gem: number; glow: number; accent: number };
  tiers: [JobTierDef, JobTierDef, JobTierDef];
}

export interface WeatherDef { type: string; color: number; count: number; speed: number; dirX: number; dirZ: number; size: number; }
export interface SkyDef { top: number; horizon: number; sun: number; sunI: number; ambI: number; fog: number; fogDensity: number; waterDeep: number; waterShallow: number; }
export interface GroundDef { low: number; mid: number; high: number; rock: number; sand: number; accent: number; }
export interface ContinentDef {
  id: number; name: string; biome: string; blurb: string;
  levels: [number, number]; seed: number; baseHeight: number; hillAmp: number; ridgeAmp: number;
  sky: SkyDef; ground: GroundDef; tree: string; treeDensity: number; rockDensity: number; grassDensity: number;
  weather: WeatherDef; landmark: string; landType: string;
}

export interface SkillDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  level: number;
  mp: number;
  cd: number;
  pct: number;
  range: number;
  radius: number;
  kind: 'melee' | 'burst' | 'ring' | 'line' | 'cone' | 'beam' | 'buff' | 'heal' | 'shield' | 'summon' | 'aoe';
  vfx: string;
  color: number;
  color2?: number;
  shake?: number;
  hits?: number;
  duration?: number;
  buff?: { stat: 'attack' | 'defense' | 'crit' | 'haste'; pct: number };
  pet?: boolean;
}
