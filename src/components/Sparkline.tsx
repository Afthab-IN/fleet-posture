export function Sparkline({
  values,
  width = 160,
  height = 36,
  min = 0,
  max = 100,
  label,
  color = 'var(--cyan)',
}: {
  values: (number | null)[];
  width?: number;
  height?: number;
  min?: number;
  max?: number;
  label: string;
  color?: string;
}) {
  const n = values.length;
  const x = (i: number) => (n <= 1 ? width / 2 : 2 + (i / (n - 1)) * (width - 4));
  const y = (v: number) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6);
  const segments: string[] = [];
  let current = '';
  values.forEach((v, i) => {
    if (v === null) {
      if (current) segments.push(current);
      current = '';
      return;
    }
    current += `${current ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
  });
  if (current) segments.push(current);
  const lastIdx = values
    .map((v, i) => (v === null ? -1 : i))
    .filter((i) => i >= 0)
    .pop();
  const last = lastIdx !== undefined ? values[lastIdx] : null;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
      className="sparkline"
    >
      {[50, 70, 90]
        .filter((t) => t > min && t < max)
        .map((t) => (
          <line key={t} x1="0" x2={width} y1={y(t)} y2={y(t)} stroke="#2a2f35" strokeDasharray="2 3" />
        ))}
      {segments.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
      ))}
      {lastIdx !== undefined && last !== null && last !== undefined && (
        <circle cx={x(lastIdx)} cy={y(last)} r="2.6" fill={color} />
      )}
    </svg>
  );
}
