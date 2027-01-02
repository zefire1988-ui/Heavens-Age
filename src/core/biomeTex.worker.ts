/// <reference lib="webworker" />
// Background builder for the 4K biome and sub-biome material maps: keeps the lazy build off the main thread.
import { materialSpecFor, biomeTexTierFor } from '../../shared/biomeLook';
import type { QualityName } from '../../shared/constants';
import { generateBiomeMaps } from './biomeTexGen';

interface Job { key: string; id: string; quality: QualityName; }

self.onmessage = (ev: MessageEvent<Job>) => {
  const { key, id, quality } = ev.data;
  const spec = materialSpecFor(id);
  if (!spec) return;
  const tier = biomeTexTierFor(quality);
  const maps = generateBiomeMaps(spec, tier.size);
  (self as unknown as Worker).postMessage(
    { key, id, quality, size: tier.size, albedo: maps.albedo.buffer, normal: maps.normal.buffer },
    [maps.albedo.buffer, maps.normal.buffer]
  );
};
