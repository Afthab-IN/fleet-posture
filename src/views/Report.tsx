import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gauge } from '../components/Gauge';
import { TrendChart } from '../components/TrendChart';
import { BandBar, ExceptionChip, SeverityChip } from '../components/ui';
import { exceptionStatus } from '../domain/exceptions';
import { buildReport, trendOf } from '../domain/report';
import { getRule } from '../domain/rules';
import { deltaClass, fmtDelta, fmtScore, longDate, pct } from '../lib/format';
import { useStore } from '../state/store';

export default function Report() {
  const s = useStore();
  const n = s.series.length;
  const [baseIdx, setBaseIdx] = useState(() => Math.max(0, n - 5));
  const cur = s.current;
  const base = s.series[Math.min(baseIdx, Math.max(0, n - 2))];
  const report = useMemo(
    () =>
      cur
        ? buildReport(
            cur.evaluation,
            base && base !== cur ? base.evaluation : null,
            s.exceptions,
            s.exceptionsAsOf,
          )
        : null,
    [cur, base, s.exceptions, s.exceptionsAsOf],
  );
  const points = useMemo(
    () => trendOf(s.series.map((x) => ({ snapshotId: x.snapshot.id, evaluation: x.evaluation }))),
    [s.series],
  );
  if (!cur || !report) return null;

  const drift = report.drift;
  const fixedByRule = new Map<string, number>();
  for (const d of drift?.improved ?? [])
    for (const r of d.resolved) fixedByRule.set(r, (fixedByRule.get(r) ?? 0) + 1);
  for (const d of drift?.worsened ?? [])
    for (const r of d.resolved) fixedByRule.set(r, (fixedByRule.get(r) ?? 0) + 1);
  const topFixed = [...fixedByRule.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const inForce = s.exceptions.filter((e) => {
    const st = exceptionStatus(e, s.exceptionsAsOf);
    return st === 'active' || st === 'expiring';
  });
  const worstLoc = [...report.locations].sort((a, b) => a.score - b.score)[0];
  const top = report.topRisks[0];

  return (
    <article className="report">
      <div className="row no-print" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <span>Compare with</span>
          <select className="select" value={baseIdx} onChange={(e) => setBaseIdx(Number(e.target.value))}>
            {s.series.slice(0, -1).map((x, i) => (
              <option key={x.snapshot.id} value={i}>
                {longDate(x.snapshot.takenAt)} ({n - 1 - i} snapshot{n - 1 - i > 1 ? 's' : ''} back)
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <Link to="/" className="btn btn-ghost">
            Back to dashboard
          </Link>
          <button className="btn btn-primary" onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
      </div>

      <header style={{ borderBottom: '2px solid var(--text)', paddingBottom: 10 }}>
        <div className="page-kicker">Cedarline Health · IT · Confidential, internal</div>
        <h1 style={{ margin: '2px 0 0', fontSize: 28 }}>Endpoint compliance report</h1>
        <div className="muted mono small">
          Data as of {longDate(report.asOf)} · {report.devices} devices · compared with{' '}
          {base ? longDate(base.snapshot.takenAt) : 'n/a'}
        </div>
      </header>

      <h2 className="report-h">Summary</h2>
      <div className="report-summary">
        <Gauge value={report.score} size={210} label="Fleet score" caption="Fleet score" />
        <div className="stack">
          <p className="report-lede" style={{ margin: 0 }}>
            The fleet scores <b className="mono">{fmtScore(report.score)}</b> out of 100
            {drift && (
              <>
                , <span className={deltaClass(drift.scoreDelta)}>{fmtDelta(drift.scoreDelta)} points</span>{' '}
                since {longDate(drift.fromAsOf)}
              </>
            )}
            . {pct(report.compliantPct)} of devices pass every check. {report.bands.critical} device
            {report.bands.critical === 1 ? ' is' : 's are'} in the critical band and need action this week
            {top ? (
              <>
                ; the largest single risk is <b>{top.name}</b> ({top.failing} device
                {top.failing === 1 ? '' : 's'})
              </>
            ) : null}
            .
            {worstLoc ? ` ${worstLoc.location} has the lowest site score (${fmtScore(worstLoc.score)}).` : ''}
          </p>
          <div className="report-kpis">
            <div className="kpi">
              <span className="kpi-label">Devices</span>
              <span className="kpi-value">{report.devices}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Fully compliant</span>
              <span className="kpi-value">{pct(report.compliantPct)}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Critical band</span>
              <span className="kpi-value" style={{ color: report.bands.critical ? 'var(--red)' : undefined }}>
                {report.bands.critical}
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Checks fixed</span>
              <span className="kpi-value delta-up">{drift?.fixedChecks ?? 0}</span>
            </div>
          </div>
          <BandBar bands={report.bands} total={report.devices} />
          <div className="legend small">
            <span>Healthy {report.bands.healthy}</span>
            <span>Watch {report.bands.watch}</span>
            <span>At risk {report.bands['at-risk']}</span>
            <span>Critical {report.bands.critical}</span>
          </div>
        </div>
      </div>

      <h2 className="report-h">Trend</h2>
      <TrendChart points={points} />

      <h2 className="report-h">Top risks</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Risk</th>
              <th>Severity</th>
              <th className="num">Devices</th>
              <th>HIPAA</th>
              <th className="hide-sm">Why it matters</th>
            </tr>
          </thead>
          <tbody>
            {report.topRisks.map((r) => (
              <tr key={r.ruleId}>
                <td>
                  <span className="mono">{r.ruleId}</span> {r.name}
                </td>
                <td>
                  <SeverityChip severity={r.severity} />
                </td>
                <td className="num mono">{r.failing}</td>
                <td className="mono small">{r.hipaa.join(', ') || 'n/a'}</td>
                <td className="small hide-sm" style={{ maxWidth: 380 }}>
                  {getRule(r.ruleId).why}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid g-12" style={{ marginTop: 8 }}>
        <section className="span-6">
          <h2 className="report-h">What was fixed</h2>
          {drift ? (
            <>
              <p style={{ marginTop: 0 }}>
                {drift.fixedChecks} failing checks resolved on{' '}
                {drift.improved.length + drift.worsened.filter((w) => w.resolved.length).length} devices;{' '}
                {drift.added.length} devices added and {drift.removed.length} retired.
              </p>
              <div className="table-wrap">
                <table className="data">
                  <tbody>
                    {topFixed.map(([ruleId, count]) => (
                      <tr key={ruleId}>
                        <td>
                          <span className="mono">{ruleId}</span> {getRule(ruleId).name}
                        </td>
                        <td className="num mono delta-up">{count} fixed</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted">Only one snapshot, nothing to compare yet.</p>
          )}
        </section>
        <section className="span-6">
          <h2 className="report-h">What got worse</h2>
          {drift && drift.worsened.length > 0 ? (
            <>
              <p style={{ marginTop: 0 }}>
                {drift.newFailedChecks} new failing checks on {drift.worsened.length} devices.
              </p>
              <div className="table-wrap">
                <table className="data">
                  <tbody>
                    {drift.worsened.slice(0, 6).map((w) => (
                      <tr key={w.id}>
                        <td className="mono">{w.hostname}</td>
                        <td className="small">{w.newFailures.map((r) => getRule(r).name).join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted">No regressions in this period.</p>
          )}
        </section>
      </div>

      <h2 className="report-h">By location</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Location</th>
              <th className="num">Devices</th>
              <th className="num">Score</th>
              <th className="num">Critical</th>
              <th className="num">At risk</th>
            </tr>
          </thead>
          <tbody>
            {report.locations.map((l) => (
              <tr key={l.location}>
                <td>{l.location}</td>
                <td className="num mono">{l.devices}</td>
                <td className="num mono">{fmtScore(l.score)}</td>
                <td className="num mono">{l.critical}</td>
                <td className="num mono">{l.atRisk}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="report-h">Accepted risk (exceptions)</h2>
      <p style={{ marginTop: 0 }}>
        {report.exceptions.active + report.exceptions.expiring} exceptions in force (
        {report.exceptions.expiring} expiring within 14 days), {report.exceptions.expired} expired and
        counting again.
      </p>
      {inForce.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Device</th>
                <th>Rule</th>
                <th>Approver</th>
                <th>Expires</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {inForce.map((e) => (
                <tr key={e.id}>
                  <td className="mono">{e.hostname}</td>
                  <td>
                    <span className="mono">{e.ruleId}</span> {getRule(e.ruleId).name}
                  </td>
                  <td>{e.approver}</td>
                  <td className="mono">{e.expiresOn}</td>
                  <td>
                    <ExceptionChip status={exceptionStatus(e, s.exceptionsAsOf)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="report-h">Method</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        Devices are checked against {cur.evaluation.ruleStats.length} enabled baseline rules mapped to the
        HIPAA Security Rule (45 CFR 164.308, 164.310, 164.312) and CIS Controls v8. A device starts at 100 and
        loses 40, 15, 6 or 2 points per critical, high, medium or low failure. Approved exceptions do not
        count until they expire. Source: weekly MDM export, processed locally; no device data leaves the IT
        workstation.
      </p>
      <p className="print-only small">Prepared by Cedarline Health IT with Fleet Posture.</p>
    </article>
  );
}
