import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Empty, ExceptionChip, PageHead, Panel, SeverityChip } from '../components/ui';
import { addDays, daysBetween } from '../domain/dates';
import {
  APPROVERS,
  MAX_EXCEPTION_DAYS,
  exceptionStatus,
  validateExceptionRequest,
  type ExceptionErrors,
  type ExceptionRequest,
} from '../domain/exceptions';
import { IT_TEAM } from '../domain/seed';
import { RULES, getRule } from '../domain/rules';
import type { ExceptionStatus, PolicyException, Severity } from '../domain/types';
import { useStore } from '../state/store';

type Filter = 'all' | 'in-force' | ExceptionStatus;

function NewException({
  onDone,
  initialDevice,
  initialRule,
}: {
  onDone: () => void;
  initialDevice: string;
  initialRule: string;
}) {
  const s = useStore();
  const ev = s.current?.evaluation;
  const [form, setForm] = useState<ExceptionRequest>({
    deviceId: initialDevice,
    ruleId: initialRule || 'OS-01',
    reason: '',
    compensatingControl: '',
    requestedBy: IT_TEAM[1].name,
    approver: '',
    expiresOn: addDays(s.today, 30),
  });
  const [errors, setErrors] = useState<ExceptionErrors>({});
  const severity: Severity =
    ev?.ruleStats.find((r) => r.ruleId === form.ruleId)?.severity ?? getRule(form.ruleId).defaultSeverity;
  const candidates = useMemo(() => {
    const list = (ev?.devices ?? []).filter((e) =>
      e.checks.some((c) => c.ruleId === form.ruleId && c.status === 'fail'),
    );
    const extra = ev?.devices.find((e) => e.device.id === form.deviceId);
    if (extra && !list.includes(extra)) list.unshift(extra);
    return list;
  }, [ev, form.ruleId, form.deviceId]);

  const set = <K extends keyof ExceptionRequest>(k: K, v: ExceptionRequest[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateExceptionRequest(form, { asOf: s.today, severity, existing: s.exceptions });
    setErrors(errs);
    if (Object.keys(errs).length) {
      const first = Object.keys(errs)[0];
      document.getElementById(`ex-${first}`)?.focus();
      return;
    }
    const n = s.exceptions.reduce((m, x) => Math.max(m, Number(x.id.replace(/\D/g, '')) || 0), 0) + 1;
    const device = ev?.byId.get(form.deviceId)?.device;
    const ex: PolicyException = {
      id: `EX-${String(n).padStart(3, '0')}`,
      deviceId: form.deviceId,
      hostname: device?.hostname ?? form.deviceId,
      ruleId: form.ruleId,
      reason: form.reason.trim(),
      compensatingControl: form.compensatingControl.trim(),
      requestedBy: form.requestedBy,
      approver: form.approver,
      createdAt: s.today,
      expiresOn: form.expiresOn,
    };
    await s.addException(ex);
    s.toast(`${ex.id} approved for ${ex.hostname} (${ex.ruleId}) until ${ex.expiresOn}.`);
    onDone();
  };

  const err = (k: keyof ExceptionRequest) =>
    errors[k] ? (
      <span className="field-error" id={`ex-${k}-err`}>
        {errors[k]}
      </span>
    ) : null;
  const aria = (k: keyof ExceptionRequest) => ({
    id: `ex-${k}`,
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `ex-${k}-err` : undefined,
  });

  return (
    <Panel
      title="Request an exception"
      meta={`max ${MAX_EXCEPTION_DAYS[severity]} days for ${severity} rules`}
    >
      <form
        onSubmit={submit}
        noValidate
        className="grid"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}
      >
        <label className="field">
          <span>Rule</span>
          <select
            className="select"
            {...aria('ruleId')}
            value={form.ruleId}
            onChange={(e) => set('ruleId', e.target.value)}
          >
            {RULES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} {r.name}
              </option>
            ))}
          </select>
          {err('ruleId')}
        </label>
        <label className="field">
          <span>Device ({candidates.length} failing this rule)</span>
          <select
            className="select"
            {...aria('deviceId')}
            value={form.deviceId}
            onChange={(e) => set('deviceId', e.target.value)}
          >
            <option value="">Choose a device</option>
            {candidates.map((c) => (
              <option key={c.device.id} value={c.device.id}>
                {c.device.hostname} · {c.device.assignedUser ?? 'unassigned'}
              </option>
            ))}
          </select>
          {err('deviceId')}
        </label>
        <label className="field">
          <span>Expires on</span>
          <input
            className="input"
            type="date"
            {...aria('expiresOn')}
            value={form.expiresOn}
            min={addDays(s.today, 1)}
            max={addDays(s.today, MAX_EXCEPTION_DAYS[severity])}
            onChange={(e) => set('expiresOn', e.target.value)}
          />
          {err('expiresOn')}
        </label>
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Business reason</span>
          <textarea
            className="textarea"
            {...aria('reason')}
            value={form.reason}
            onChange={(e) => set('reason', e.target.value)}
            placeholder="Why this device cannot meet the rule yet, and when it will"
          />
          {err('reason')}
        </label>
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Compensating control</span>
          <input
            className="input"
            {...aria('compensatingControl')}
            value={form.compensatingControl}
            onChange={(e) => set('compensatingControl', e.target.value)}
            placeholder="What reduces the risk in the meantime"
          />
          {err('compensatingControl')}
        </label>
        <label className="field">
          <span>Requested by</span>
          <select
            className="select"
            {...aria('requestedBy')}
            value={form.requestedBy}
            onChange={(e) => set('requestedBy', e.target.value)}
          >
            {IT_TEAM.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}, {p.title}
              </option>
            ))}
          </select>
          {err('requestedBy')}
        </label>
        <label className="field">
          <span>Approver</span>
          <select
            className="select"
            {...aria('approver')}
            value={form.approver}
            onChange={(e) => set('approver', e.target.value)}
          >
            <option value="">Choose an approver</option>
            {APPROVERS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}, {p.title}
              </option>
            ))}
          </select>
          {err('approver')}
        </label>
        <div className="row" style={{ alignSelf: 'end' }}>
          <SeverityChip severity={severity} />
          <button type="submit" className="btn btn-primary">
            Record approved exception
          </button>
          <button type="button" className="btn btn-ghost" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  );
}

export default function Exceptions() {
  const s = useStore();
  const [params, setParams] = useSearchParams();
  const prefillDevice = params.get('for') ?? '';
  const [open, setOpen] = useState(Boolean(params.get('rule')));
  const [filter, setFilter] = useState<Filter>('all');
  const [confirm, setConfirm] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      s.exceptions
        .map((e) => ({ e, status: exceptionStatus(e, s.exceptionsAsOf) }))
        .sort((a, b) => a.e.expiresOn.localeCompare(b.e.expiresOn)),
    [s.exceptions, s.exceptionsAsOf],
  );
  const shown = rows.filter(({ status }) =>
    filter === 'all'
      ? true
      : filter === 'in-force'
        ? status === 'active' || status === 'expiring'
        : status === filter,
  );
  const count = (f: Filter) =>
    f === 'all'
      ? rows.length
      : rows.filter(({ status }) =>
          f === 'in-force' ? status === 'active' || status === 'expiring' : status === f,
        ).length;

  const done = () => {
    setOpen(false);
    setParams({}, { replace: true });
  };

  const revoke = async (id: string) => {
    if (confirm !== id) {
      setConfirm(id);
      return;
    }
    setConfirm(null);
    await s.revokeException(id);
    s.toast(`${id} revoked. The device is scored on that rule again.`);
  };

  return (
    <>
      <PageHead
        kicker="04 · Exceptions"
        title="Policy exceptions"
        sub="Time-boxed, approved deviations from the baseline. An exception stops a failure from counting until its expiry date; after that it counts again automatically."
        actions={
          !open && (
            <button className="btn btn-primary" onClick={() => setOpen(true)}>
              New exception
            </button>
          )
        }
      />
      {open && (
        <div style={{ marginBottom: 12 }}>
          <NewException onDone={done} initialDevice={prefillDevice} initialRule={params.get('rule') ?? ''} />
        </div>
      )}
      <Panel
        title="Register"
        meta={`evaluated as of ${s.exceptionsAsOf}`}
        actions={
          <div className="seg" role="group" aria-label="Filter exceptions">
            {(['all', 'in-force', 'expiring', 'expired', 'revoked'] as Filter[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === 'in-force' ? 'In force' : f[0]?.toUpperCase() + f.slice(1)}{' '}
                <span className="mono dim">{count(f)}</span>
              </button>
            ))}
          </div>
        }
        flush
      >
        {shown.length === 0 ? (
          <Empty title="No exceptions in this view" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Device · rule</th>
                  <th>Reason and control</th>
                  <th className="hide-sm">Approved</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map(({ e, status }) => {
                  const left = daysBetween(s.exceptionsAsOf, e.expiresOn);
                  return (
                    <tr key={e.id}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {e.id}
                      </td>
                      <td>
                        <Link to={`?device=${encodeURIComponent(e.deviceId)}`} className="mono">
                          {e.hostname}
                        </Link>
                        <div>
                          <Link to={`/rules/${e.ruleId}`} className="mono small">
                            {e.ruleId}
                          </Link>{' '}
                          <span className="small dim">{getRule(e.ruleId).name}</span>
                        </div>
                      </td>
                      <td className="small" style={{ maxWidth: 420 }}>
                        {e.reason}
                        <div className="dim">Control: {e.compensatingControl}</div>
                      </td>
                      <td className="small hide-sm">
                        {e.approver}
                        <div className="dim">
                          {e.createdAt}, asked by {e.requestedBy}
                        </div>
                      </td>
                      <td className="mono small">
                        {e.expiresOn}
                        <div
                          className={left < 0 ? 'delta-down' : left <= 14 ? '' : 'dim'}
                          style={left >= 0 && left <= 14 ? { color: 'var(--amber)' } : undefined}
                        >
                          {e.revokedAt
                            ? `revoked ${e.revokedAt}`
                            : left < 0
                              ? `${-left}d ago`
                              : `${left}d left`}
                        </div>
                      </td>
                      <td>
                        <ExceptionChip status={status} />
                      </td>
                      <td>
                        {(status === 'active' || status === 'expiring') && (
                          <button
                            className={`btn btn-sm ${confirm === e.id ? 'btn-danger' : 'btn-ghost'}`}
                            onClick={() => revoke(e.id)}
                          >
                            {confirm === e.id ? 'Confirm revoke' : 'Revoke'}
                          </button>
                        )}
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
        Policy: reason and compensating control required, approver cannot be the requester, critical rules
        need the Privacy &amp; Security Officer and last at most {MAX_EXCEPTION_DAYS.critical} days. These
        checks run in <span className="mono">src/domain/exceptions.ts</span> and are unit tested.
      </p>
    </>
  );
}
