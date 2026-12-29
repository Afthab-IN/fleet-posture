import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TrendChart } from '../components/TrendChart';
import { BandChip, Empty, PageHead, Panel } from '../components/ui';
import { diffFleets, type DeviceDrift } from '../domain/drift';
import { trendOf } from '../domain/report';
import { getRule } from '../domain/rules';
import type { DeviceEvaluation } from '../domain/types';
import { deltaClass, fmtDelta, fmtScore, longDate, shortDate } from '../lib/format';
import { useStore } from '../state/store';

function DriftList({ items, kind }: { items: DeviceDrift[]; kind: 'worse' | 'fixed' }) {
  if (items.length === 0)
    return <Empty title={kind === 'worse' ? 'Nothing got worse' : 'Nothing fixed in this window'} />;
  return (
    <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
      <table className="data">
        <thead>
          <tr>
            <th>Device</th>
            <th>{kind === 'worse' ? 'New failures' : 'Resolved'}</th>
            <th className="num">Score</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id}>
              <td>
                <Link to={`?device=${encodeURIComponent(d.id)}`} className="mono">
                  {d.hostname}
                </Link>
                <div className="small dim">{d.location}</div>
              </td>
              <td className="small">
                {(kind === 'worse' ? d.newFailures : d.resolved).map((r) => (
                  <div key={r}>
                    <span className="mono">{r}</span> <span className="dim">{getRule(r).name}</span>
                  </div>
                ))}
                {kind === 'worse' && d.resolved.length > 0 && (
                  <div className="dim">also fixed {d.resolved.join(', ')}</div>
                )}
              </td>
              <td className="num mono">
                {d.from}
                <span className="dim"> → </span>
                <span className={kind === 'worse' ? 'delta-down' : 'delta-up'}>{d.to}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeviceList({ items, empty }: { items: DeviceEvaluation[]; empty: string }) {
  if (items.length === 0) return <Empty title={empty} />;
  return (
    <table className="data">
      <tbody>
        {items.map((e) => (
          <tr key={e.device.id}>
            <td>
              <span className="mono">{e.device.hostname}</span>
              <div className="small dim">
                {e.device.osName} {e.device.osVersion} · {e.device.assignedUser ?? 'unassigned'}
              </div>
            </td>
            <td>
              <BandChip band={e.band} />
            </td>
            <td className="num mono">{e.score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Trend() {
  const s = useStore();
  const ids = s.series.map((x) => x.snapshot.id);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const aId = pair?.[0] && ids.includes(pair[0]) ? pair[0] : (s.previous?.snapshot.id ?? ids[0] ?? '');
  const bId = pair?.[1] && ids.includes(pair[1]) ? pair[1] : (s.current?.snapshot.id ?? '');
  const a = s.series.find((x) => x.snapshot.id === aId);
  const b = s.series.find((x) => x.snapshot.id === bId);
  const points = useMemo(
    () => trendOf(s.series.map((x) => ({ snapshotId: x.snapshot.id, evaluation: x.evaluation }))),
    [s.series],
  );
  const drift = useMemo(() => (a && b ? diffFleets(a.evaluation, b.evaluation) : null), [a, b]);

  const pick = (id: string) => {
    if (!pending) {
      setPending(id);
      return;
    }
    const [x, y] = ids.indexOf(pending) <= ids.indexOf(id) ? [pending, id] : [id, pending];
    setPair([x, y]);
    setPending(null);
  };
  const preset = (weeksBack: number) => {
    const last = ids.length - 1;
    setPair([ids[Math.max(0, last - weeksBack)] ?? '', ids[last] ?? '']);
    setPending(null);
  };
  const labelOf = (id: string) => {
    const snap = s.series.find((x) => x.snapshot.id === id)?.snapshot;
    return snap
      ? `${longDate(snap.takenAt)} · ${snap.source === 'import' ? 'CSV import' : 'weekly sync'}`
      : id;
  };

  if (s.series.length === 0) return <Empty title="No snapshots" />;

  return (
    <>
      <PageHead
        kicker="05 · Trend & drift"
        title="Trend and drift"
        sub="Weekly snapshots of the fleet, all scored with the current baseline so the line is comparable. Pick any two to see exactly what changed."
      />
      <div className="grid g-12">
        <Panel
          title="Fleet score"
          className="span-12"
          meta={
            pending
              ? `first point: ${shortDate(s.series.find((x) => x.snapshot.id === pending)?.snapshot.takenAt ?? '')}, pick a second`
              : 'click two points to compare'
          }
        >
          <TrendChart points={points} selected={pending ? [pending] : [aId, bId]} onSelect={pick} />
        </Panel>

        <Panel
          title="Compare snapshots"
          className="span-12"
          actions={
            <div className="row">
              <button className="btn btn-sm" onClick={() => preset(1)}>
                Last week
              </button>
              <button className="btn btn-sm" onClick={() => preset(4)}>
                4 weeks
              </button>
              <button className="btn btn-sm" onClick={() => preset(ids.length - 1)}>
                Whole window
              </button>
            </div>
          }
        >
          <div
            className="grid"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}
          >
            <label className="field">
              <span>From (A)</span>
              <select className="select" value={aId} onChange={(e) => setPair([e.target.value, bId])}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {labelOf(id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>To (B)</span>
              <select className="select" value={bId} onChange={(e) => setPair([aId, e.target.value])}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {labelOf(id)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {drift && (
            <div
              className="grid"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16, marginTop: 16 }}
            >
              <div className="kpi">
                <span className="kpi-label">Score A → B</span>
                <span className="kpi-value">
                  {fmtScore(drift.scoreFrom)}
                  <span className="dim" style={{ fontSize: 18 }}>
                    {' '}
                    →{' '}
                  </span>
                  {fmtScore(drift.scoreTo)}
                </span>
                <span className={`kpi-note num ${deltaClass(drift.scoreDelta)}`}>
                  {fmtDelta(drift.scoreDelta)} points
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Checks fixed</span>
                <span className="kpi-value delta-up">{drift.fixedChecks}</span>
                <span className="kpi-note">
                  {drift.improved.length} device{drift.improved.length === 1 ? '' : 's'} improved
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">New failures</span>
                <span
                  className="kpi-value"
                  style={{ color: drift.newFailedChecks ? 'var(--red)' : undefined }}
                >
                  {drift.newFailedChecks}
                </span>
                <span className="kpi-note">
                  {drift.worsened.length} device{drift.worsened.length === 1 ? '' : 's'} got worse
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">New devices</span>
                <span className="kpi-value">{drift.added.length}</span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Gone devices</span>
                <span className="kpi-value">{drift.removed.length}</span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Unchanged</span>
                <span className="kpi-value dim">{drift.unchanged}</span>
              </div>
            </div>
          )}
          {aId === bId && (
            <p className="notice" style={{ marginTop: 12 }}>
              A and B are the same snapshot, so nothing differs.
            </p>
          )}
        </Panel>

        {drift && (
          <>
            <Panel title="Got worse" className="fit span-6" meta={`${drift.worsened.length}`} flush>
              <DriftList items={drift.worsened} kind="worse" />
            </Panel>
            <Panel title="Fixed" className="fit span-6" meta={`${drift.improved.length}`} flush>
              <DriftList items={drift.improved} kind="fixed" />
            </Panel>
            <Panel title="New devices" className="fit span-4" meta={`${drift.added.length}`} flush>
              <DeviceList items={drift.added} empty="No new devices" />
            </Panel>
            <Panel title="Gone devices" className="fit span-4" meta={`${drift.removed.length}`} flush>
              <DeviceList items={drift.removed} empty="No devices left the fleet" />
            </Panel>
            <Panel title="By rule" className="fit span-4" meta="failing devices A → B" flush>
              <table className="data">
                <tbody>
                  {drift.rules
                    .filter((r) => r.from || r.to)
                    .sort((x, y) => x.delta - y.delta)
                    .map((r) => (
                      <tr key={r.ruleId}>
                        <td>
                          <Link to={`/rules/${r.ruleId}`} className="mono">
                            {r.ruleId}
                          </Link>{' '}
                          <span className="small dim">{getRule(r.ruleId).name}</span>
                        </td>
                        <td className="num mono">
                          {r.from} → {r.to}
                        </td>
                        <td className={`num mono ${deltaClass(r.delta, false)}`}>
                          {r.delta === 0 ? '±0' : fmtDelta(r.delta, 0)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </Panel>
          </>
        )}
      </div>
    </>
  );
}
