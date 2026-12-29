// Lazy-loads the generated content pack and builds fast lookup indexes.
import type { DungeonDef, ItemBase, LandmarkDef, MonsterDef, QuestDef, SetDef, ShopStock, TownDef, WorldBossDef } from '../../shared/types';
import { clearChunkReloadMark } from '../core/chunkReload';

export interface Content {
  items: Map<string, ItemBase>;
  itemList: ItemBase[];
  sets: Map<string, SetDef>;
  setList: SetDef[];
  monsters: MonsterDef[];
  monstersById: Map<string, MonsterDef>;
  monstersByContinent: MonsterDef[][];
  worldBosses: WorldBossDef[];
  worldBossesById: Map<string, WorldBossDef>;
  worldBossesByContinent: WorldBossDef[][];
  dungeons: DungeonDef[];
  dungeonsById: Map<string, DungeonDef>;
  dungeonsByContinent: DungeonDef[][];
  towns: TownDef[];
  townsByContinent: TownDef[][];
  townsById: Map<string, TownDef>;
  landmarks: LandmarkDef[];
  landmarksById: Map<string, LandmarkDef>;
  quests: QuestDef[];
  questsById: Map<string, QuestDef>;
  shops: Map<string, ShopStock>;
}

let cached: Content | null = null;

export async function loadContent(): Promise<Content> {
  if (cached) return cached;
  const [itemsJ, monstersJ, dungeonsJ, worldJ] = await Promise.all([
    import('./generated/items.json'),
    import('./generated/monsters.json'),
    import('./generated/dungeons.json'),
    import('./generated/world.json')
  ]);
  clearChunkReloadMark();
  const itemsRaw = (itemsJ.default ?? itemsJ) as { items: ItemBase[]; sets: SetDef[] };
  const monstersRaw = (monstersJ.default ?? monstersJ) as { monsters: MonsterDef[] };
  const dungeonsRaw = (dungeonsJ.default ?? dungeonsJ) as { dungeons: DungeonDef[] };
  const worldRaw = (worldJ.default ?? worldJ) as { towns: TownDef[]; landmarks: LandmarkDef[]; worldBosses: WorldBossDef[]; quests: QuestDef[]; shops: ShopStock[] };

  const content: Content = {
    items: new Map(itemsRaw.items.map((i) => [i.id, i])),
    itemList: itemsRaw.items,
    sets: new Map(itemsRaw.sets.map((s) => [s.id, s])),
    setList: itemsRaw.sets,
    monsters: monstersRaw.monsters,
    monstersById: new Map(monstersRaw.monsters.map((m) => [m.id, m])),
    monstersByContinent: Array.from({ length: 9 }, () => []),
    worldBosses: worldRaw.worldBosses,
    worldBossesById: new Map(worldRaw.worldBosses.map((b) => [b.id, b])),
    worldBossesByContinent: Array.from({ length: 9 }, () => []),
    dungeons: dungeonsRaw.dungeons,
    dungeonsById: new Map(dungeonsRaw.dungeons.map((d) => [d.id, d])),
    dungeonsByContinent: Array.from({ length: 9 }, () => []),
    towns: worldRaw.towns,
    townsByContinent: Array.from({ length: 9 }, () => []),
    townsById: new Map(worldRaw.towns.map((t) => [t.id, t])),
    landmarks: worldRaw.landmarks,
    landmarksById: new Map(worldRaw.landmarks.map((l) => [l.id, l])),
    quests: worldRaw.quests,
    questsById: new Map(worldRaw.quests.map((q) => [q.id, q])),
    shops: new Map(worldRaw.shops.map((s) => [s.id, s]))
  };
  for (const m of content.monsters) content.monstersByContinent[m.continent].push(m);
  for (const b of content.worldBosses) content.worldBossesByContinent[b.continent].push(b);
  for (const d of content.dungeons) content.dungeonsByContinent[d.continent].push(d);
  for (const t of content.towns) content.townsByContinent[t.continent].push(t);
  cached = content;
  return content;
}
