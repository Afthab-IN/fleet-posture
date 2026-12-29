import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CopyButton } from '../components/CopyButton';
import { Empty, PageHead, Panel, SeverityChip } from '../components/ui';
import { playbookFor } from '../domain/playbooks';
import { RULES, RULES_BY_ID, getRule } from '../domain/rules';
import { ruleRisk } from '../domain/scoring';
import { buildTickets } from '../domain/tickets';
import type { Platform } from '../domain/types';
import { PLATFORM_LABEL } from '../lib/format';
import { useStore } from '../state/store';

export default function Rules() {
  const s = useStore();
  const { ruleId } = useParams();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const ev = s.current?.evaluation;
  const stats = useMemo(
    () =>
      [...(ev?.ruleStats ?? [])].sort(
        (a, b) => ruleRisk(b) - ruleRisk(a) || b.failing - a.failing || a.ruleId.localeCompare(b.ruleId),
      ),
    [ev],
  );
  const activeId = ruleId && RULES_BY_ID.has(ruleId) ? ruleId : (stats[0]?.ruleId ?? RULES[0]?.id ?? '');
  const rule = getRule(activeId);
  const stat = ev?.ruleStats.find((r) => r.ruleId === activeId);
  const disabled = !stat;
  const failing = useMemo(
    () =>
      (ev?.devices ?? [])
        .map((e) => ({ e, c: e.checks.find((c) => c.ruleId === activeId) }))
        .filter((x) => x.c?.status === 'fail')
        .sort(
          (a, b) =>
            a.e.device.location.localeCompare(b.e.device.location) ||
            a.e.device.hostname.localeCompare(b.e.device.hostname),
        ),
    [ev, activeId],
  );
  const excepted = (ev?.devices ?? []).filter((e) =>
    e.checks.some((c) => c.ruleId === activeId && c.status === 'excepted'),
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pb = playbookFor(activeId);
  const platforms = (Object.keys(pb.commands) as Platform[]).filter((p) => (pb.commands[p]?.length ?? 0) > 0);
  const failingPlatforms = new Set(failing.map((x) => x.e.device.platform));
  const defaultTab = platforms.find((p) => failingPlatforms.has(p)) ?? platforms[0] ?? 'windows';
  const [tabState, setTab] = useState<{ rule: string; tab: Platform } | null>(null);
  const tab = tabState?.rule === activeId ? tabState.tab : defaultTab;

  const raise = async (ids: string[]) => {
    const evals = failing.filter((x) => ids.includes(x.e.device.id)).map((x) => x.e);
    const tickets = buildTickets(evals, { asOf: s.today, existing: s.tickets, ruleFilter: [activeId] });
    if (!tickets.length) {
      s.toast(`Every selected ${activeId} failure already has an open ticket.`);
      return;
    }
    await s.addTickets(tickets);
    s.toast(`Created ${tickets.length} ${activeId} ticket${tickets.length > 1 ? 's' : ''}.`);
    setPicked(new Set());
  };

  return (
    <>
      <PageHead
        kicker="03 · Rule failures"
        title="Rule failures and playbooks"
        sub="Each baseline rule, the devices failing it, and the exact steps and commands to fix them."
      />
      <div className="grid g-12">
        <Panel title="Baseline rules" className="span-4" meta="ranked by risk" flush>
          <nav aria-label="Rules">
            <table className="data">
              <tbody>
                {stats.map((r) => {
                  const def = getRule(r.ruleId);
                  const isActive = r.ruleId === activeId;
                  return (
                    <tr key={r.ruleId} style={isActive ? { background: 'var(--bg-3)' } : undefined}>
                      <td style={{ borderLeft: `2px solid ${isActive ? 'var(--cyan)' : 'transparent'}` }}>
                        <Link to={`/rules/${r.ruleId}`} aria-current={isActive ? 'page' : undefined}>
                          <span className="mono">{r.ruleId}</span>{' '}
                          <span style={{ color: 'var(--text)' }}>{def.name}</span>
                        </Link>
                        <div className="row" style={{ marginTop: 3 }}>
                          <SeverityChip severity={r.severity} />
                          <span className="small dim">{def.category}</span>
                        </div>
                      </td>
                      <td className="num">
                        <div
                          className="mono"
                          style={{
                            color: r.failing
                              ? r.severity === 'critical'
                                ? 'var(--red)'
                                : 'var(--amber)'
                              : 'var(--cyan)',
                          }}
                        >
                          {r.failing}
                        </div>
                        <div className="small dim mono">{r.passRate.toFixed(0)}%</div>
                      </td>
                    </tr>
                  );
                })}
                {RULES.filter((r) => !ev?.ruleStats.some((x) => x.ruleId === r.id)).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/rules/${r.id}`}>
                        <span className="mono">{r.id}</span> {r.name}
                      </Link>
                      <div className="small dim">Disabled in baseline</div>
                    </td>
                    <td className="num dim">off</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </nav>
        </Panel>

        <div className="span-8 stack">
          <Panel
            title={`${rule.id} · ${rule.name}`}
            meta={
              stat
                ? `${stat.failing} failing · ${stat.excepted} excepted · ${stat.applicable} in scope`
                : 'disabled'
            }
          >
            <div className="stack">
              <div className="row">
                <SeverityChip severity={stat?.severity ?? rule.defaultSeverity} />
                <span className="chip plain">{rule.category}</span>
                {rule.threshold && (
                  <span className="chip plain">
                    {rule.threshold.label}:{' '}
                    {s.rules.find((c) => c.ruleId === rule.id)?.threshold ?? rule.threshold.default}{' '}
                    {rule.threshold.unit}
                  </span>
                )}
                <Link to="/baseline" className="small">
                  Edit in baseline
                </Link>
              </div>
              <p style={{ margin: 0 }}>{rule.summary}</p>
              <p className="muted" style={{ margin: 0 }}>
                <b style={{ color: 'var(--text)' }}>Why it matters: </b>
                {rule.why}
              </p>
              <div>
                <h3 className="section-title">Maps to</h3>
                <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }} className="small">
                  {rule.frameworks.map((fw) => (
                    <li key={fw.framework + fw.id} style={{ padding: '2px 0' }}>
                      <span
                        className="mono"
                        style={{ color: fw.framework === 'HIPAA' ? 'var(--cyan)' : 'var(--watch)' }}
                      >
                        {fw.framework} {fw.id}
                      </span>{' '}
                      <span className="muted">{fw.title}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {disabled && (
                <div className="notice">
                  This rule is disabled in the baseline, so no device is evaluated against it.
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title="Failing devices"
            meta={`${failing.length}`}
            actions={
              failing.length > 0 ? (
                <div className="row">
                  {picked.size > 0 && (
                    <button className="btn btn-sm" onClick={() => raise([...picked])}>
                      Ticket {picked.size} selected
                    </button>
                  )}
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => raise(failing.map((x) => x.e.device.id))}
                  >
                    Ticket all {failing.length}
                  </button>
                </div>
              ) : undefined
            }
            flush
          >
            {failing.length === 0 ? (
              <Empty title={disabled ? 'Rule disabled' : 'No device fails this rule'}>
                {!disabled && 'Nothing to fix here right now.'}
              </Empty>
            ) : (
              <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          className="checkbox"
                          aria-label="Select all failing devices"
                          checked={picked.size === failing.length}
                          onChange={(e) =>
                            setPicked(
                              e.target.checked ? new Set(failing.map((x) => x.e.device.id)) : new Set(),
                            )
                          }
                        />
                      </th>
                      <th>Device</th>
                      <th className="hide-sm">Location</th>
                      <th>Found</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {failing.map(({ e, c }) => (
                      <tr key={e.device.id}>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox"
                            aria-label={`Select ${e.device.hostname}`}
                            checked={picked.has(e.device.id)}
                            onChange={() =>
                              setPicked((p) => {
                                const n = new Set(p);
                                if (n.has(e.device.id)) n.delete(e.device.id);
                                else n.add(e.device.id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td>
                          <button
                            className="row-link"
                            onClick={() =>
                              setParams((p) => {
                                const n = new URLSearchParams(p);
                                n.set('device', e.device.id);
                                return n;
                              })
                            }
                          >
                            {e.device.hostname}
                          </button>
                          <div className="small dim">
                            {e.device.assignedUser ?? 'Unassigned'} · {PLATFORM_LABEL[e.device.platform]}
                          </div>
                        </td>
                        <td className="small hide-sm">{e.device.location}</td>
                        <td className="small">{c?.observed}</td>
                        <td>
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() =>
                              navigate(`/exceptions?for=${encodeURIComponent(e.device.id)}&rule=${activeId}`)
                            }
                          >
                            Exception
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {excepted.length > 0 && (
              <p
                className="small dim"
                style={{ padding: '8px 14px', margin: 0, borderTop: '1px solid var(--line)' }}
              >
                Excepted (not counted): {excepted.map((e) => e.device.hostname).join(', ')}.{' '}
                <Link to="/exceptions">Review exceptions</Link>
              </p>
            )}
          </Panel>

          <Panel title="Remediation playbook" meta={pb.effort}>
            <ol className="steps">
              {pb.steps.map((st) => (
                <li key={st}>{st}</li>
              ))}
            </ol>
            {platforms.length > 0 && (
              <>
                <div className="tabs" role="tablist" aria-label="Platform" style={{ marginTop: 12 }}>
                  {platforms.map((p) => (
                    <button
                      key={p}
                      role="tab"
                      id={`tab-${p}`}
                      aria-selected={tab === p}
                      aria-controls={`panel-${p}`}
                      onClick={() => setTab({ rule: activeId, tab: p })}
                    >
                      {PLATFORM_LABEL[p]}
                      {failingPlatforms.has(p) && (
                        <span className="mono small" style={{ color: 'var(--amber)' }}>
                          {' '}
                          {failing.filter((x) => x.e.device.platform === p).length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <div
                  role="tabpanel"
                  id={`panel-${tab}`}
                  aria-labelledby={`tab-${tab}`}
                  className="stack"
                  style={{ marginTop: 12 }}
                >
                  {(pb.commands[tab] ?? []).map((cmd) => (
                    <div className="cmd" key={cmd.label}>
                      <div className="cmd-head">
                        <span>
                          <span className="cmd-shell">{cmd.shell}</span>
                          {cmd.label}
                        </span>
                        <CopyButton text={cmd.code} />
                      </div>
                      <pre>{cmd.code}</pre>
                    </div>
                  ))}
                </div>
              </>
            )}
            <p className="small muted" style={{ marginBottom: 0 }}>
              <b style={{ color: 'var(--text)' }}>Done when: </b>
              {pb.verify}
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
