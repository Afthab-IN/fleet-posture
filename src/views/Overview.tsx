import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Gauge } from '../components/Gauge';
import { Sparkline } from '../components/Sparkline';
import { BandBar, BandChip, PageHead, Panel, SeverityChip } from '../components/ui';
import { exceptionStatus } from '../domain/exceptions';
import { buildReport } from '../domain/report';
import { getRule } from '../domain/rules';
import { BAND_LABEL, SEVERITY_PENALTY } from '../domain/scoring';
import { isOverdue } from '../domain/tickets';
import type { ScoreBand } from '../domain/types';
import { deltaClass, fmtDelta, fmtScore, longDate, pct, shortDate } from '../lib/format';
import { useStore } from '../state/store';

const START_KEY = 'fp.start.dismissed';

function StartHere({ onClose }: { onClose: () => void }) {
  return (
    <section className="start" aria-labelledby="start-title">
      <div>
        <div className="page-kicker">Start here · 20 seconds</div>
        <h2 id="start-title">Which laptops put patient data at risk today, and how do we fix them?</h2>
        <p>
          Cedarline Health (fictional) has 9 clinics, 162 staff and about 180 devices looked after by an IT
          team of three. This dashboard reads their device management export, checks every device against a
          security baseline mapped to HIPAA and CIS Controls, and turns the gaps into a ranked to-do list with
          exact fix steps.
        </p>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            Got it, hide this
          </button>
        </div>
      </div>
      <ol>
        <li>
          <span className="start-idx">01</span>
          <b>Read the gauge</b>
          Each device starts at 100 and loses points per failed check. A single critical gap, such as an
          unencrypted disk, drops it into the amber zone.
        </li>
        <li>
          <span className="start-idx">02</span>
          <b>Open the fleet grid</b>
          One square per device, coloured by score. Click any square to see what is wrong, its history, and
          the command that fixes it.
        </li>
        <li>
          <span className="start-idx">03</span>
          <b>Act and report</b>
          Raise tickets in bulk, record time-boxed exceptions with an approver, import a fresh export to see
          drift, and print the one-page report for leadership.
        </li>
      </ol>
    </section>
  );
}

export function Overview() {
  const s = useStore();
  const [showStart, setShowStart] = useState(() => {
    try {
      return localStorage.getItem(START_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const hideStart = () => {
    setShowStart(false);
    try {
      localStorage.setItem(START_KEY, '1');
    } catch {
      /* storage blocked: the panel just reappears next visit */
    }
  };

  const cur = s.current;
  if (!cur) {
    return (
      <>
        <PageHead kicker="01 · Overview" title="Fleet overview" />
        <div className="empty">
          <strong>No snapshots yet</strong>
          <Link to="/import">Import an MDM export</Link> or reset the demo data.
        </div>
      </>
    );
  }
  const ev = cur.evaluation;
  const first = s.series[0]?.evaluation;
  const prev = s.previous?.evaluation;
  const report = buildReport(ev, null, s.exceptions, s.exceptionsAsOf);
  const total = ev.devices.length;
  const openTickets = s.tickets.filter((t) => t.status !== 'resolved');
  const overdue = openTickets.filter((t) => isOverdue(t, s.today)).length;
  const exStatuses = s.exceptions.map((e) => exceptionStatus(e, s.exceptionsAsOf));
  const inForce = exStatuses.filter((x) => x === 'active' || x === 'expiring').length;
  const expiring = exStatuses.filter((x) => x === 'expiring').length;
  const worst = [...ev.devices]
    .sort((a, b) => a.score - b.score || a.device.hostname.localeCompare(b.device.hostname))
    .slice(0, 8);
  const maxRisk = Math.max(1, ...report.topRisks.map((r) => r.risk));
  const bandOrder: ScoreBand[] = ['healthy', 'watch', 'at-risk', 'critical'];

  return (
    <>
      <PageHead
        kicker="01 · Overview"
        title="Endpoint posture"
        sub={
          <>
            {total} devices across 9 clinics and the remote team, evaluated against {ev.ruleStats.length}{' '}
            baseline rules as of {longDate(cur.snapshot.takenAt)}.
          </>
        }
        actions={
          <>
            {!showStart && (
              <button className="btn btn-ghost" onClick={() => setShowStart(true)}>
                What is this?
              </button>
            )}
            <Link className="btn" to="/report">
              Leadership report
            </Link>
            <Link className="btn btn-primary" to="/fleet">
              Open fleet grid
            </Link>
          </>
        }
      />
      {showStart && <StartHere onClose={hideStart} />}

      <div className="grid g-12">
        <Panel title="Fleet score" className="span-4" meta="mean of device scores">
          <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
            <Gauge value={ev.score} size={220} label="Fleet score" caption="Fleet score" />
          </div>
          <div className="row" style={{ justifyContent: 'space-around', marginTop: 4 }}>
            <div className="kpi">
              <span className="kpi-label">vs last week</span>
              <span className={`num ${prev ? deltaClass(ev.score - prev.score) : 'dim'}`}>
                {prev ? fmtDelta(ev.score - prev.score) : 'n/a'}
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">vs {first ? shortDate(first.asOf) : '...'}</span>
              <span className={`num ${first ? deltaClass(ev.score - first.score) : 'dim'}`}>
                {first ? fmtDelta(ev.score - first.score) : 'n/a'}
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Fully compliant</span>
              <span className="num">{pct(ev.compliantPct)}</span>
            </div>
          </div>
        </Panel>

        <Panel title="Device bands" className="span-4" meta={`${total} units`}>
          <BandBar bands={ev.bands} total={total} />
          <table className="data" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Band</th>
                <th>Score range</th>
                <th className="num">Units</th>
                <th className="num">Share</th>
              </tr>
            </thead>
            <tbody>
              {bandOrder.map((b, i) => (
                <tr key={b}>
                  <td>
                    <Link to={`/fleet?band=${b}`} aria-label={`Show ${BAND_LABEL[b]} devices`}>
                      <BandChip band={b} />
                    </Link>
                  </td>
                  <td className="mono dim">{['90 to 100', '70 to 89', '50 to 69', '0 to 49'][i]}</td>
                  <td className="num mono">{ev.bands[b]}</td>
                  <td className="num mono dim">{total ? ((ev.bands[b] / total) * 100).toFixed(0) : 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Workload" className="span-4">
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div className="kpi">
              <span className="kpi-label">Failing checks</span>
              <span className="kpi-value">{ev.failingChecks}</span>
              <span className="kpi-note">
                <Link to="/rules">across {ev.ruleStats.filter((r) => r.failing > 0).length} rules</Link>
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Critical devices</span>
              <span className="kpi-value" style={{ color: ev.bands.critical ? 'var(--red)' : undefined }}>
                {ev.bands.critical}
              </span>
              <span className="kpi-note">
                <Link to="/fleet?band=critical">show them</Link>
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Open tickets</span>
              <span className="kpi-value">{openTickets.length}</span>
              <span className={`kpi-note ${overdue ? 'delta-down' : ''}`}>
                <Link to="/tickets">{overdue ? `${overdue} overdue` : 'none overdue'}</Link>
              </span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Exceptions in force</span>
              <span className="kpi-value">{inForce}</span>
              <span
                className={`kpi-note ${expiring ? '' : 'dim'}`}
                style={{ color: expiring ? 'var(--amber)' : undefined }}
              >
                <Link to="/exceptions">
                  {expiring ? `${expiring} expiring within 14 days` : 'none expiring soon'}
                </Link>
              </span>
            </div>
          </div>
        </Panel>

        <Panel title="Top risks" className="span-7" meta="failing devices × severity weight" flush>
          <table className="data">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Severity</th>
                <th className="num">Failing</th>
                <th style={{ width: '32%' }}>Risk weight</th>
              </tr>
            </thead>
            <tbody>
              {report.topRisks.map((r) => (
                <tr key={r.ruleId}>
                  <td>
                    <Link to={`/rules/${r.ruleId}`} className="mono">
                      {r.ruleId}
                    </Link>{' '}
                    {r.name}
                  </td>
                  <td>
                    <SeverityChip severity={r.severity} />
                  </td>
                  <td className="num mono">{r.failing}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <div className="bar" style={{ flex: 1 }}>
                        <i
                          style={{
                            width: `${(r.risk / maxRisk) * 100}%`,
                            background:
                              r.severity === 'critical'
                                ? 'var(--red)'
                                : r.severity === 'high'
                                  ? 'var(--amber)'
                                  : 'var(--watch)',
                          }}
                        />
                      </div>
                      <span className="mono small dim" style={{ width: 34, textAlign: 'right' }}>
                        {r.risk}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small dim" style={{ padding: '8px 14px', margin: 0 }}>
            Weights: critical {SEVERITY_PENALTY.critical}, high {SEVERITY_PENALTY.high}, medium{' '}
            {SEVERITY_PENALTY.medium}, low {SEVERITY_PENALTY.low} points per failing device.
          </p>
        </Panel>

        <Panel title="12-week trend" className="span-5" meta={<Link to="/trend">open trend & drift</Link>}>
          <Sparkline
            values={s.series.map((x) => x.evaluation.score)}
            width={440}
            height={110}
            min={40}
            max={100}
            label="Fleet score over the last snapshots"
          />
          <div className="spread small dim mono" style={{ marginTop: 4 }}>
            <span>{s.series[0] ? shortDate(s.series[0].snapshot.takenAt) : ''}</span>
            <span>{shortDate(cur.snapshot.takenAt)}</span>
          </div>
          <div className="row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
            <div className="kpi">
              <span className="kpi-label">Low</span>
              <span className="num">{fmtScore(Math.min(...s.series.map((x) => x.evaluation.score)))}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">High</span>
              <span className="num">{fmtScore(Math.max(...s.series.map((x) => x.evaluation.score)))}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Snapshots</span>
              <span className="num">{s.series.length}</span>
            </div>
          </div>
        </Panel>

        <Panel title="Highest-risk devices" className="span-6" meta="lowest scores first" flush>
          <table className="data">
            <thead>
              <tr>
                <th>Device</th>
                <th className="hide-sm">User</th>
                <th>Failing</th>
                <th className="num">Score</th>
              </tr>
            </thead>
            <tbody>
              {worst.map((e) => (
                <tr key={e.device.id}>
                  <td>
                    <Link to={`?device=${encodeURIComponent(e.device.id)}`} className="mono">
                      {e.device.hostname}
                    </Link>
                    <div className="small dim">{e.device.location}</div>
                  </td>
                  <td className="small hide-sm">
                    {e.device.assignedUser ?? 'Unassigned'}
                    {e.device.userStatus === 'departed' && <span className="delta-down"> (departed)</span>}
                  </td>
                  <td className="mono small">{e.failing.map((c) => c.ruleId).join(' ')}</td>
                  <td
                    className="num mono"
                    style={{ color: e.band === 'critical' ? 'var(--red)' : 'var(--amber)' }}
                  >
                    {e.score}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="By location" className="span-6" flush>
          <table className="data">
            <thead>
              <tr>
                <th>Location</th>
                <th className="num">Units</th>
                <th style={{ width: '30%' }}>Score</th>
                <th className="num">Crit</th>
                <th className="num">At risk</th>
              </tr>
            </thead>
            <tbody>
              {report.locations.map((l) => (
                <tr key={l.location}>
                  <td>
                    <Link to={`/fleet?location=${encodeURIComponent(l.location)}`}>{l.location}</Link>
                  </td>
                  <td className="num mono">{l.devices}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <div className="bar" style={{ flex: 1 }}>
                        <i
                          style={{
                            width: `${l.score}%`,
                            background:
                              l.score >= 90 ? 'var(--cyan)' : l.score >= 70 ? 'var(--watch)' : 'var(--amber)',
                          }}
                        />
                      </div>
                      <span className="mono small" style={{ width: 36, textAlign: 'right' }}>
                        {fmtScore(l.score)}
                      </span>
                    </div>
                  </td>
                  <td className="num mono" style={{ color: l.critical ? 'var(--red)' : undefined }}>
                    {l.critical}
                  </td>
                  <td className="num mono" style={{ color: l.atRisk ? 'var(--amber)' : undefined }}>
                    {l.atRisk}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
      <p className="small dim" style={{ marginTop: 16 }}>
        Rule severities and thresholds come from the <Link to="/baseline">baseline</Link>.{' '}
        {getRule('ENC-01').name} maps to HIPAA 164.312(a)(2)(iv); every rule lists its citations on the{' '}
        <Link to="/rules">rule failures</Link> page.
      </p>
    </>
  );
}
