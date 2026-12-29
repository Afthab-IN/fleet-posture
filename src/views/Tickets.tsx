import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, PageHead, Panel } from '../components/ui';
import { isOverdue, ticketsToCsv } from '../domain/tickets';
import type { Ticket, TicketStatus } from '../domain/types';
import { downloadText } from '../lib/download';
import { useStore } from '../state/store';

const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  'in-progress': 'In progress',
  resolved: 'Resolved',
};

export default function Tickets() {
  const s = useStore();
  const [status, setStatus] = useState<'active' | TicketStatus | 'all'>('active');
  const [assignee, setAssignee] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const assignees = [...new Set(s.tickets.map((t) => t.assignee))].sort();
  const shown = useMemo(
    () =>
      s.tickets
        .filter((t) =>
          status === 'all' ? true : status === 'active' ? t.status !== 'resolved' : t.status === status,
        )
        .filter((t) => !assignee || t.assignee === assignee)
        .sort(
          (a, b) =>
            a.priority.localeCompare(b.priority) ||
            a.dueOn.localeCompare(b.dueOn) ||
            a.id.localeCompare(b.id),
        ),
    [s.tickets, status, assignee],
  );
  const open = s.tickets.filter((t) => t.status !== 'resolved');
  const overdue = open.filter((t) => isOverdue(t, s.today));
  const byPriority = (p: Ticket['priority']) => open.filter((t) => t.priority === p).length;

  return (
    <>
      <PageHead
        kicker="06 · Tickets"
        title="Remediation tickets"
        sub="Raised from the fleet grid, a rule, or a device. Each carries the failing checks and the platform's fix commands, so it can be pasted into any service desk."
        actions={
          <button
            className="btn"
            disabled={shown.length === 0}
            onClick={() => downloadText(`cedarline-remediation-tickets-${s.today}.csv`, ticketsToCsv(shown))}
          >
            Export {shown.length} as CSV
          </button>
        }
      />
      <div className="grid g-12" style={{ marginBottom: 12 }}>
        {(['P1', 'P2', 'P3', 'P4'] as const).map((p) => (
          <Panel
            key={p}
            title={p}
            className="span-3"
            meta={{ P1: '2 days', P2: '7 days', P3: '14 days', P4: '30 days' }[p]}
          >
            <div className="kpi">
              <span
                className="kpi-value"
                style={{ color: p === 'P1' && byPriority(p) ? 'var(--red)' : undefined }}
              >
                {byPriority(p)}
              </span>
              <span className="kpi-note">open</span>
            </div>
          </Panel>
        ))}
      </div>
      <Panel
        title="Queue"
        meta={`${open.length} open · ${overdue.length} overdue`}
        actions={
          <div className="row">
            <select
              className="select"
              aria-label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              style={{ height: 28 }}
            >
              <option value="active">Open and in progress</option>
              <option value="open">Open</option>
              <option value="in-progress">In progress</option>
              <option value="resolved">Resolved</option>
              <option value="all">All</option>
            </select>
            <select
              className="select"
              aria-label="Assignee"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              style={{ height: 28 }}
            >
              <option value="">Everyone</option>
              {assignees.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </div>
        }
        flush
      >
        {shown.length === 0 ? (
          <Empty title={s.tickets.length ? 'No tickets in this view' : 'No tickets yet'}>
            {!s.tickets.length && (
              <>
                Select failing devices in the <Link to="/fleet">fleet grid</Link> or open a{' '}
                <Link to="/rules">rule</Link> to raise them.
              </>
            )}
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Title</th>
                  <th className="hide-sm">Assignee</th>
                  <th>Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => {
                  const late = isOverdue(t, s.today);
                  return (
                    <tr key={t.id}>
                      <td>
                        <span className="mono">{t.id}</span>
                        <div>
                          <span
                            className={`chip ${t.priority === 'P1' ? 'sev-critical' : t.priority === 'P2' ? 'sev-high' : t.priority === 'P3' ? 'sev-medium' : 'sev-low'}`}
                          >
                            {t.priority}
                          </span>
                        </div>
                      </td>
                      <td style={{ maxWidth: 560 }}>
                        <button
                          className="row-link"
                          style={{ fontFamily: 'var(--sans)', fontSize: 14, color: 'var(--text)' }}
                          aria-expanded={expanded === t.id}
                          onClick={() => setExpanded(expanded === t.id ? null : t.id)}
                        >
                          {t.title}
                        </button>
                        <div className="small dim">
                          <Link to={`?device=${encodeURIComponent(t.deviceId)}`}>{t.hostname}</Link> ·{' '}
                          {t.location} · rules {t.ruleIds.join(', ')}
                        </div>
                        {expanded === t.id && (
                          <pre
                            className="mono small"
                            style={{
                              whiteSpace: 'pre-wrap',
                              margin: '8px 0 0',
                              padding: 10,
                              background: '#0e1012',
                              border: '1px solid var(--line)',
                            }}
                          >
                            {t.description}
                          </pre>
                        )}
                      </td>
                      <td className="small hide-sm">{t.assignee}</td>
                      <td className="mono small">
                        {t.dueOn}
                        {late && <div className="delta-down">overdue</div>}
                      </td>
                      <td>
                        <select
                          className="select"
                          aria-label={`Status of ${t.id}`}
                          value={t.status}
                          onChange={async (e) => {
                            const next = e.target.value as TicketStatus;
                            await s.updateTicket(t.id, { status: next });
                            s.toast(`${t.id} marked ${STATUS_LABEL[next].toLowerCase()}.`);
                          }}
                          style={{ height: 28 }}
                        >
                          {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((k) => (
                            <option key={k} value={k}>
                              {STATUS_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="small dim" style={{ marginTop: 12 }}>
        Resolving a ticket does not change the score: the device has to pass the check in the next export.
        That is deliberate.
      </p>
    </>
  );
}
