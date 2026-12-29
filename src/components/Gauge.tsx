import { bandFor } from '../domain/scoring';

const SWEEP = 120;

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const p0 = polar(cx, cy, r, from);
  const p1 = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
}

const angleFor = (v: number) => -SWEEP + (Math.max(0, Math.min(100, v)) / 100) * SWEEP * 2;

const BAND_COLOR = {
  healthy: 'var(--cyan)',
  watch: 'var(--watch)',
  'at-risk': 'var(--amber)',
  critical: 'var(--red)',
} as const;

const ZONES: [number, number, string][] = [
  [0, 50, 'var(--red)'],
  [50, 70, 'var(--amber)'],
  [70, 90, 'var(--watch)'],
  [90, 100, 'var(--cyan)'],
];

/** 240-degree instrument gauge with band zones, ticks and a tabular readout. */
export function Gauge({
  value,
  size = 200,
  label = 'Score',
  caption,
}: {
  value: number;
  size?: number;
  label?: string;
  caption?: string;
}) {
  const c = 100;
  const color = BAND_COLOR[bandFor(value)];
  const ticks = Array.from({ length: 11 }, (_, i) => i * 10);
  const needle = polar(c, c, 62, angleFor(value));
  return (
    <svg
      viewBox="0 0 200 170"
      width={size}
      height={(size * 170) / 200}
      role="img"
      aria-label={`${label}: ${value.toFixed(1)} out of 100`}
      className="gauge"
    >
      {ZONES.map(([a, b, col]) => (
        <path
          key={a}
          d={arc(c, c, 88, angleFor(a) + 0.8, angleFor(b) - 0.8)}
          stroke={col}
          strokeWidth="3"
          fill="none"
          opacity="0.55"
        />
      ))}
      <path d={arc(c, c, 74, -SWEEP, SWEEP)} className="g-track" strokeWidth="12" fill="none" />
      {value > 0 && (
        <path d={arc(c, c, 74, -SWEEP, angleFor(value))} stroke={color} strokeWidth="12" fill="none" />
      )}
      {ticks.map((t) => {
        const a = angleFor(t);
        const p0 = polar(c, c, 93, a);
        const p1 = polar(c, c, t % 50 === 0 ? 101 : 97, a);
        return (
          <line
            key={t}
            x1={p0.x}
            y1={p0.y}
            x2={p1.x}
            y2={p1.y}
            className="g-tick"
            strokeWidth={t % 50 === 0 ? 1.6 : 1}
          />
        );
      })}
      <line x1={c} y1={c} x2={needle.x} y2={needle.y} className="g-needle" strokeWidth="1.5" opacity="0.8" />
      <circle cx={c} cy={c} r="3.5" className="g-text" />
      <text x={c} y={c + 34} textAnchor="middle" className="num g-text" fontSize="30" fontWeight="500">
        {value.toFixed(1)}
      </text>
      <text x={c} y={c + 52} textAnchor="middle" fontSize="10" letterSpacing="1.6" className="g-dim">
        {(caption ?? label).toUpperCase()}
      </text>
      <text
        x={polar(c, c, 84, -SWEEP).x - 2}
        y={polar(c, c, 84, -SWEEP).y + 16}
        fontSize="9"
        className="num g-dim"
        textAnchor="middle"
      >
        0
      </text>
      <text
        x={polar(c, c, 84, SWEEP).x + 2}
        y={polar(c, c, 84, SWEEP).y + 16}
        fontSize="9"
        className="num g-dim"
        textAnchor="middle"
      >
        100
      </text>
    </svg>
  );
}

/** Small ring gauge for tables and the drawer header. */
export function MiniGauge({ value, size = 44 }: { value: number; size?: number }) {
  const color = BAND_COLOR[bandFor(value)];
  return (
    <svg viewBox="0 0 44 44" width={size} height={size} role="img" aria-label={`Score ${value} of 100`}>
      <path d={arc(22, 22, 17, -SWEEP, SWEEP)} className="g-track" strokeWidth="4" fill="none" />
      {value > 0 && (
        <path d={arc(22, 22, 17, -SWEEP, angleFor(value))} stroke={color} strokeWidth="4" fill="none" />
      )}
      <text x="22" y="26" textAnchor="middle" fontSize="12" className="num g-text">
        {Math.round(value)}
      </text>
    </svg>
  );
}
