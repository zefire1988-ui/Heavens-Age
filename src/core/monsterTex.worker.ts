/// <reference lib="webworker" />
// Background builder for the 4K monster and boss material maps: keeps the lazy build off the main thread.
import type { QualityName } from '../../shared/constants';
import { monsterSurfaceById, monsterTexTierFor } from '../../shared/monsterLook';
import { generateMonsterMaps } from './monsterTexGen';

interface Job { key: string; id: string; quality: QualityName; }

self.onmessage = (ev: MessageEvent<Job>) => {
  const { key, id, quality } = ev.data;
  const spec = monsterSurfaceById(id);
  if (!spec) return;
  const tier = monsterTexTierFor(quality);
  const data = generateMonsterMaps(spec, tier.size);
  (self as unknown as Worker).postMessage(
    { key, id, quality, data },
    [data.albedo.buffer, data.normal.buffer, data.roughness.buffer]
  );
};
