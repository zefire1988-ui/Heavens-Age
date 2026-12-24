// World-space floating labels (damage numbers and other short texts) follow the HUD size,
// so on a small screen they cover less of the world too.
let scale = 1;
export function setLabelScale(v: number): void {
  scale = Math.max(0.5, Math.min(1.25, Number.isFinite(v) ? v : 1));
}
export function labelScale(): number {
  return scale;
}
