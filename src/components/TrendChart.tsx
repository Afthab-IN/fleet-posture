import { useState } from 'react';
import type { TrendPoint } from '../domain/report';
import { shortDate } from '../lib/format';

const W = 1000;
const H = 290;
const PAD = { l: 40, r: 16, t: 14, b: 30 };

/**
 * Fleet score and compliant-device share over time. Every point is a focusable button so the
 * chart is usable from the keyboard, and a hidden table repeats the data for screen readers.
 */
export function TrendChart({
  points,
  selected,
  onSelect,
}: {
  points: TrendPoint[];
  selected?: string[];
  onSelect?: (snapshotId: string) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / 100) * ih;
  const line = (key: 'score' | 'compliantPct') =>
    points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const area = n ? `${line('score')} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z` : '';
  const hp = hover !== null ? points[hover] : null;

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="group" aria-label="Fleet score trend">
        <defs>
          <linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#3fd0dc" stopOpacity="0.22" />
            <stop offset="1" stopColor="#3fd0dc" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* band zones */}
        <rect x={PAD.l} y={y(100)} width={iw} height={y(90) - y(100)} fill="#3fd0dc" opacity="0.05" />
        <rect x={PAD.l} y={y(50)} width={iw} height={y(0) - y(50)} fill="#ff5c52" opacity="0.04" />
        {[0, 25, 50, 70, 90, 100].map((t) => (
          <g key={t}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 50 || t === 70 || t === 90 ? '#343a41' : '#262a2f'}
              strokeDasharray={t % 25 === 0 ? '' : '3 4'}
            />
            <text
              x={PAD.l - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              fontSize="10.5"
              fill="#87919b"
              className="num"
            >
              {t}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <text
            key={p.snapshotId}
            x={x(i)}
            y={H - 10}
            textAnchor={n > 1 && i === n - 1 ? 'end' : n > 1 && i === 0 ? 'start' : 'middle'}
            fontSize="10.5"
            fill="#87919b"
            className="num"
          >
            {n > 8 && i % 2 === 1 && i !== n - 1 ? '' : shortDate(p.asOf)}
          </text>
        ))}
        {n > 0 && <path d={area} fill="url(#trend-fill)" />}
        {n > 0 && (
          <path
            d={line('compliantPct')}
            fill="none"
            stroke="#87919b"
            strokeWidth="1.4"
            strokeDasharray="4 4"
          />
        )}
        {n > 0 && (
          <path d={line('score')} fill="none" stroke="#3fd0dc" strokeWidth="2" strokeLinejoin="round" />
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={y(0)} stroke="#4a525b" />}
        {points.map((p, i) => {
          const isSel = selected?.includes(p.snapshotId);
          return (
            <g key={p.snapshotId}>
              <rect
                x={x(i) - iw / Math.max(n - 1, 1) / 2}
                y={PAD.t}
                width={iw / Math.max(n - 1, 1)}
                height={ih}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(p.snapshotId)}
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
              />
              <circle
                cx={x(i)}
                cy={y(p.score)}
                r={isSel ? 5.5 : hover === i ? 4.5 : 3}
                fill={isSel ? '#ffd166' : '#15171a'}
                stroke={isSel ? '#ffd166' : '#3fd0dc'}
                strokeWidth="1.6"
                tabIndex={0}
                role="button"
                aria-label={`${shortDate(p.asOf)}: score ${p.score.toFixed(1)}, ${p.compliantPct.toFixed(1)}% fully compliant${onSelect ? '. Press Enter to compare.' : ''}`}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect?.(p.snapshotId);
                  }
                }}
                onClick={() => onSelect?.(p.snapshotId)}
              />
            </g>
          );
        })}
        {hp && hover !== null && (
          <g transform={`translate(${Math.min(x(hover) + 10, W - 170)}, ${PAD.t + 4})`} pointerEvents="none">
            <rect width="160" height="62" fill="#0f1113" stroke="#3b424a" />
            <text x="10" y="18" fontSize="11" fill="#aab3bc" className="num">
              {shortDate(hp.asOf)} · {hp.devices} units
            </text>
            <text x="10" y="36" fontSize="12" fill="#3fd0dc" className="num">
              score {hp.score.toFixed(1)}
            </text>
            <text x="10" y="53" fontSize="11" fill="#aab3bc" className="num">
              compliant {hp.compliantPct.toFixed(1)}% · crit {hp.critical}
            </text>
          </g>
        )}
      </svg>
      <div className="legend" style={{ padding: '0 4px' }}>
        <span>
          <i style={{ background: '#3fd0dc', height: 2 }} /> Fleet score
        </span>
        <span>
          <i style={{ borderTop: '2px dashed #87919b', height: 0 }} /> Fully compliant devices (%)
        </span>
      </div>
      <table className="sr-only">
        <caption>Fleet score by snapshot</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Score</th>
            <th>Compliant %</th>
            <th>Critical devices</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.snapshotId}>
              <td>{p.asOf}</td>
              <td>{p.score}</td>
              <td>{p.compliantPct}</td>
              <td>{p.critical}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
