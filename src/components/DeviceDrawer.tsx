import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { daysBetween } from '../domain/dates';
import { deviceHistory } from '../domain/drift';
import { playbookFor } from '../domain/playbooks';
import { getRule } from '../domain/rules';
import { buildTickets } from '../domain/tickets';
import type { CheckResult } from '../domain/types';
import { PLATFORM_LABEL, shortDate } from '../lib/format';
import { useStore } from '../state/store';
import { CopyButton } from './CopyButton';
import { MiniGauge } from './Gauge';
import { Sparkline } from './Sparkline';
import { BandChip, SeverityChip, StatusChip } from './ui';

const ORDER: Record<CheckResult['status'], number> = { fail: 0, excepted: 1, pass: 2, na: 3 };
const SEV: Record<CheckResult['severity'], number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function DeviceDrawer({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const store = useStore();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const ev = store.current?.evaluation.byId.get(deviceId);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (e.key === 'Tab' && ref.current) {
        const items = ref.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex="0"]',
        );
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  const history = useMemo(
    () =>
      deviceHistory(
        deviceId,
        store.series.map((s) => ({ snapshotId: s.snapshot.id, evaluation: s.evaluation })),
      ),
    [deviceId, store.series],
  );

  if (!ev) {
    return (
      <>
        <div className="scrim" onClick={onClose} />
        <div className="drawer" role="dialog" aria-modal="true" aria-label="Device not found" ref={ref}>
          <div className="drawer-head">
            <h2>Device not in the current snapshot</h2>
            <button ref={closeRef} className="btn btn-ghost" onClick={onClose} style={{ marginLeft: 'auto' }}>
              Close
            </button>
          </div>
        </div>
      </>
    );
  }

  const d = ev.device;
  const checks = [...ev.checks].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || SEV[a.severity] - SEV[b.severity],
  );
  const asOf = store.current?.snapshot.takenAt ?? store.today;
  const openTickets = store.tickets.filter((t) => t.deviceId === d.id && t.status !== 'resolved');
  const events = history.filter((h) => h.event === 'changed' || h.event === 'first-seen').reverse();

  const createTicket = async () => {
    const t = buildTickets([ev], { asOf: store.today, existing: store.tickets });
    if (t.length === 0) {
      store.toast('Every failing check on this device already has an open ticket.');
      return;
    }
    await store.addTickets(t);
    store.toast(`Created ${t[0]?.id} for ${d.hostname}.`);
  };

  const facts: [string, string][] = [
    [
      'User',
      d.assignedUser ? `${d.assignedUser}${d.userStatus === 'departed' ? ' (departed)' : ''}` : 'Unassigned',
    ],
    ['Department', d.department],
    ['Location', d.location],
    ['Platform', PLATFORM_LABEL[d.platform]],
    ['OS', `${d.osName} ${d.osVersion}`],
    ['Build', d.osBuild || 'n/a'],
    ['Model', d.model],
    ['Serial', d.serial],
    ['Last check-in', `${d.lastCheckIn} (${daysBetween(d.lastCheckIn, asOf)}d)`],
    ['Last patched', d.unknownFields?.includes('lastPatchedAt') ? 'not reported' : d.lastPatchedAt],
    ['Enrolled', d.enrolledAt],
    ['Warranty end', d.unknownFields?.includes('warrantyEnd') ? 'not reported' : d.warrantyEnd],
  ];

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" ref={ref}>
        <div className="drawer-head">
          <MiniGauge value={ev.score} size={52} />
          <div style={{ minWidth: 0 }}>
            <h2 id="drawer-title">{d.hostname}</h2>
            <div className="row small muted">
              <BandChip band={ev.band} />
              <span>
                {ev.failing.length} failing · {ev.checks.filter((c) => c.status === 'excepted').length}{' '}
                excepted
              </span>
            </div>
          </div>
          <button
            ref={closeRef}
            className="btn btn-ghost"
            onClick={onClose}
            style={{ marginLeft: 'auto' }}
            aria-label="Close device details"
          >
            Close
          </button>
        </div>
        <div className="drawer-body">
          <dl className="facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>

          <div className="row">
            <button className="btn btn-primary" onClick={createTicket} disabled={ev.failing.length === 0}>
              Create remediation ticket
            </button>
            {openTickets.length > 0 && (
              <Link className="btn btn-ghost" to="/tickets">
                {openTickets.length} open ticket{openTickets.length > 1 ? 's' : ''}
              </Link>
            )}
          </div>

          <section>
            <h3 className="section-title">Checks ({checks.length})</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Rule</th>
                    <th>Status</th>
                    <th>Found</th>
                  </tr>
                </thead>
                <tbody>
                  {checks.map((c) => (
                    <tr key={c.ruleId}>
                      <td>
                        <Link to={`/rules/${c.ruleId}`} className="mono">
                          {c.ruleId}
                        </Link>{' '}
                        <span className="small">{getRule(c.ruleId).name}</span>
                        <div>
                          <SeverityChip severity={c.severity} />
                        </div>
                      </td>
                      <td>
                        <StatusChip status={c.status} />
                      </td>
                      <td className="small">
                        <div>{c.observed}</div>
                        {c.status === 'fail' && <div className="dim">Expected: {c.expected}</div>}
                        {c.status === 'excepted' && <div className="dim">Exception {c.exceptionId}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {ev.failing.length > 0 && (
            <section>
              <h3 className="section-title">Recommended actions</h3>
              <div className="stack">
                {ev.failing.map((c) => {
                  const pb = playbookFor(c.ruleId);
                  const cmd = pb.commands[d.platform]?.[0];
                  return (
                    <div key={c.ruleId} className="cmd">
                      <div className="cmd-head">
                        <span>
                          <span className="cmd-shell">{c.ruleId}</span>
                          {pb.steps[0]}
                        </span>
                      </div>
                      {cmd && (
                        <>
                          <div className="cmd-head">
                            <span>
                              <span className="cmd-shell">{cmd.shell}</span>
                              {cmd.label}
                            </span>
                            <CopyButton text={cmd.code} />
                          </div>
                          <pre>{cmd.code}</pre>
                        </>
                      )}
                      <div className="cmd-head" style={{ borderBottom: 0 }}>
                        <Link to={`/rules/${c.ruleId}`}>Full playbook</Link>
                        <button
                          className="btn btn-sm btn-ghost"
                          onClick={() =>
                            navigate(`/exceptions?for=${encodeURIComponent(d.id)}&rule=${c.ruleId}`)
                          }
                        >
                          Request exception
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h3 className="section-title">History ({history.length} snapshots)</h3>
            <Sparkline
              values={history.map((h) => h.score)}
              width={560}
              height={48}
              label={`Score history for ${d.hostname}`}
            />
            {events.length === 0 ? (
              <p className="small dim">No changes in this window.</p>
            ) : (
              <ul className="small" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
                {events.map((h) => (
                  <li key={h.snapshotId} style={{ padding: '4px 0', borderBottom: '1px dotted #30353b' }}>
                    <span className="mono dim">{shortDate(h.asOf)}</span>{' '}
                    {h.event === 'first-seen' ? (
                      <span>
                        First seen
                        {h.newFailures.length ? `, failing ${h.newFailures.join(', ')}` : ', fully compliant'}
                      </span>
                    ) : (
                      <span>
                        {h.resolved.length > 0 && (
                          <span className="delta-up">fixed {h.resolved.join(', ')} </span>
                        )}
                        {h.newFailures.length > 0 && (
                          <span className="delta-down">new {h.newFailures.join(', ')} </span>
                        )}
                      </span>
                    )}
                    <span className="mono dim"> → {h.score}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
