import { useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { exceptionStatus } from '../domain/exceptions';
import { isOverdue } from '../domain/tickets';
import { fmtScore, longDate } from '../lib/format';
import { useStore } from '../state/store';

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/fleet', label: 'Fleet' },
  { to: '/rules', label: 'Rule failures' },
  { to: '/exceptions', label: 'Exceptions' },
  { to: '/trend', label: 'Trend & drift' },
  { to: '/tickets', label: 'Tickets' },
  { to: '/import', label: 'Import CSV' },
  { to: '/baseline', label: 'Baseline' },
  { to: '/report', label: 'Report' },
];

function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="2" fill="none" stroke="#3b424a" />
      <rect x="5" y="5" width="4" height="4" fill="#3fd0dc" />
      <rect x="10" y="5" width="4" height="4" fill="#3fd0dc" />
      <rect x="15" y="5" width="4" height="4" fill="#87a07a" />
      <rect x="5" y="10" width="4" height="4" fill="#3fd0dc" />
      <rect x="10" y="10" width="4" height="4" fill="#f2a33a" />
      <rect x="15" y="10" width="4" height="4" fill="#3fd0dc" />
      <rect x="5" y="15" width="4" height="4" fill="#3fd0dc" />
      <rect x="10" y="15" width="4" height="4" fill="#3fd0dc" />
      <rect x="15" y="15" width="4" height="4" fill="#ff5c52" />
    </svg>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const s = useStore();
  const [confirming, setConfirming] = useState(false);
  const ev = s.current?.evaluation;
  const prev = s.previous?.evaluation;
  const openTickets = s.tickets.filter((t) => t.status !== 'resolved');
  const overdue = openTickets.filter((t) => isOverdue(t, s.today)).length;
  const expiring = s.exceptions.filter((e) => exceptionStatus(e, s.exceptionsAsOf) === 'expiring').length;
  const failingRules = ev?.ruleStats.filter((r) => r.failing > 0).length ?? 0;
  const badges: Record<string, string | undefined> = {
    '/rules': failingRules ? String(failingRules) : undefined,
    '/exceptions': expiring ? `${expiring}!` : undefined,
    '/tickets': openTickets.length ? `${openTickets.length}${overdue ? '!' : ''}` : undefined,
  };

  const reset = async () => {
    if (!confirming) {
      setConfirming(true);
      window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    setConfirming(false);
    await s.resetDemo();
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Fleet Posture home">
          <Mark />
          <span>
            <span className="brand-name">FLEET POSTURE</span>
            <span className="brand-org">Cedarline Health IT</span>
          </span>
        </Link>
        <div className="readouts" aria-label="Fleet readouts">
          <div className="readout">
            <span className="readout-label">Snapshot</span>
            <span className="readout-value">{s.current ? longDate(s.current.snapshot.takenAt) : '...'}</span>
          </div>
          <div className="readout">
            <span className="readout-label">Units</span>
            <span className="readout-value">{ev?.devices.length ?? 0}</span>
          </div>
          <div className="readout">
            <span className="readout-label">Fleet score</span>
            <span className="readout-value" style={{ color: 'var(--cyan)' }}>
              {ev ? fmtScore(ev.score) : '...'}
              {ev && prev && (
                <span className="dim small">
                  {' '}
                  ({ev.score - prev.score >= 0 ? '+' : '−'}
                  {Math.abs(ev.score - prev.score).toFixed(1)} wk)
                </span>
              )}
            </span>
          </div>
          <div className="readout">
            <span className="readout-label">Critical</span>
            <span className="readout-value" style={{ color: ev?.bands.critical ? 'var(--red)' : undefined }}>
              {ev?.bands.critical ?? 0}
            </span>
          </div>
          <div className="readout">
            <span className="readout-label">Source</span>
            <span className="readout-value">
              {s.current?.snapshot.source === 'import' ? 'CSV import' : 'Seeded MDM sync'}
            </span>
          </div>
        </div>
        <div className="top-actions">
          <button className={`btn btn-sm ${confirming ? 'btn-danger' : 'btn-ghost'}`} onClick={reset}>
            {confirming ? 'Click again to reset' : 'Reset demo data'}
          </button>
        </div>
      </header>
      <nav className="rail" aria-label="Sections">
        <ol>
          {NAV.map((n, i) => (
            <li key={n.to}>
              <NavLink to={n.to} end={n.end}>
                <span className="rail-idx">{String(i + 1).padStart(2, '0')}</span>
                <span>{n.label}</span>
                {badges[n.to] && <span className="rail-badge">{badges[n.to]}</span>}
              </NavLink>
            </li>
          ))}
        </ol>
        <div className="rail-foot">
          <p>Fictional company, synthetic data.</p>
          <p>Stored only in this browser{s.persistent ? '' : ' (memory only)'}.</p>
        </div>
      </nav>
      <main id="main" tabIndex={-1}>
        {s.error && (
          <div className="notice" role="alert" style={{ marginBottom: 12 }}>
            {s.error}
          </div>
        )}
        {!s.persistent && (
          <div className="notice" style={{ marginBottom: 12 }}>
            This browser blocked local storage, so changes will be lost on reload. Everything else works.
          </div>
        )}
        {children}
      </main>
      <div className="toasts" aria-live="polite" role="status">
        {s.toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
