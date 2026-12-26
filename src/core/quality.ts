// Browser side of the graphics tier picker: reads the device clues once, then resolves the tier for this load.
import type { QualityName } from '../../shared/constants';
import { isPhoneHints, resolveQualityOnLoad, type DeviceHints } from '../../shared/quality';

export { deviceHints, isPhoneHints };

let cachedHints: DeviceHints | null = null;

/** Reads the device clues once: touch, pixel ratio, screen size, cores, memory and the WebGL renderer string. */
function deviceHints(): DeviceHints {
  if (cachedHints) return cachedHints;
  const nav = typeof navigator !== 'undefined' ? navigator : ({} as Navigator);
  const win = typeof window !== 'undefined' ? window : ({ innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1 } as Window);
  const ua = (nav as any).userAgent || '';
  const touch = typeof window !== 'undefined' && ('ontouchstart' in window || (nav.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(ua));
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      gpu = String(renderer || '').toLowerCase();
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  } catch { /* GPU string is optional */ }
  cachedHints = {
    touch,
    dpr: win.devicePixelRatio || 1,
    shortSide: Math.min(win.innerWidth || 1280, win.innerHeight || 800),
    cores: Number((nav as any).hardwareConcurrency) || 0,
    memoryGB: Number((nav as any).deviceMemory) || 0,
    gpu
  };
  return cachedHints;
}

/** Resolves the tier for this load: ?perf=low|medium|high wins, then a locked saved choice, then the device. */
export function resolveQualityForLoad(save: { settings: { quality: QualityName; qualityLocked?: boolean } }, search: string): QualityName {
  const q = resolveQualityOnLoad({ search, hints: deviceHints(), saved: save.settings.quality, locked: !!save.settings.qualityLocked });
  save.settings.quality = q;
  return q;
}
