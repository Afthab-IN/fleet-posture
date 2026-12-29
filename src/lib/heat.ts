/**
 * Continuous heat colour for a device score. Each band keeps its hue (red, amber, sage, cyan)
 * and gets brighter toward the top of the band, so two "at risk" devices at 51 and 68 are
 * distinguishable at a glance.
 */
const STOPS: [number, [number, number, number]][] = [
  [0, [178, 40, 34]],
  [49, [240, 71, 61]],
  [50, [196, 112, 24]],
  [69, [236, 160, 56]],
  [70, [110, 132, 100]],
  [89, [150, 176, 134]],
  [90, [30, 140, 150]],
  [100, [56, 196, 208]],
];

export function heatColor(score: number): string {
  const s = Math.max(0, Math.min(100, score));
  for (let i = 0; i < STOPS.length - 1; i++) {
    const [a, ca] = STOPS[i] as [number, [number, number, number]];
    const [b, cb] = STOPS[i + 1] as [number, [number, number, number]];
    if (s >= a && s <= b) {
      const t = b === a ? 0 : (s - a) / (b - a);
      const mix = ca.map((v, k) => Math.round(v + ((cb[k] ?? v) - v) * t));
      return `rgb(${mix.join(', ')})`;
    }
  }
  return 'rgb(63, 208, 220)';
}
