import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BandChip, Empty, PageHead, Panel } from '../components/ui';
import { toCsv } from '../domain/csv';
import { daysBetween } from '../domain/dates';
import { RULES } from '../domain/rules';
import { BAND_LABEL } from '../domain/scoring';
import { buildTickets } from '../domain/tickets';
import { DEPARTMENTS, LOCATIONS, PLATFORMS, type DeviceEvaluation, type ScoreBand } from '../domain/types';
import { downloadText } from '../lib/download';
import { PLATFORM_LABEL } from '../lib/format';
import { heatColor } from '../lib/heat';
import { useStore } from '../state/store';

type GroupBy = 'location' | 'department' | 'platform';
const BANDS: ScoreBand[] = ['healthy', 'watch', 'at-risk', 'critical'];

export default function Fleet() {
  const s = useStore();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [groupBy, setGroupBy] = useState<GroupBy>('location');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const f = {
    location: params.get('location') ?? '',
    department: params.get('department') ?? '',
    platform: params.get('platform') ?? '',
    rule: params.get('rule') ?? '',
    band: params.get('band') ?? '',
    q: params.get('q') ?? '',
  };
  const setFilter = (key: keyof typeof f, value: string) => {
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const currentEval = s.current?.evaluation;
  const all = useMemo(() => currentEval?.devices ?? [], [currentEval]);
  const asOf = s.current?.snapshot.takenAt ?? s.today;
  const visible = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return all.filter((e) => {
      const d = e.device;
      if (f.location && d.location !== f.location) return false;
      if (f.department && d.department !== f.department) return false;
      if (f.platform && d.platform !== f.platform) return false;
      if (f.band && e.band !== f.band) return false;
      if (f.rule && !e.failing.some((c) => c.ruleId === f.rule)) return false;
      if (q && !`${d.hostname} ${d.assignedUser ?? ''} ${d.serial} ${d.model}`.toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [all, f.location, f.department, f.platform, f.band, f.rule, f.q]);

  const groups = useMemo(() => {
    const keyOf = (e: DeviceEvaluation) =>
      groupBy === 'location'
        ? e.device.location
        : groupBy === 'department'
          ? e.device.department
          : PLATFORM_LABEL[e.device.platform];
    const order: string[] =
      groupBy === 'location'
        ? [...LOCATIONS]
        : groupBy === 'department'
          ? [...DEPARTMENTS]
          : PLATFORMS.map((p) => PLATFORM_LABEL[p]);
    const map = new Map<string, DeviceEvaluation[]>(order.map((k) => [k, []]));
    const totals = new Map<string, number>(order.map((k) => [k, 0]));
    for (const e of all) totals.set(keyOf(e), (totals.get(keyOf(e)) ?? 0) + 1);
    for (const e of visible) map.get(keyOf(e))?.push(e);
    for (const list of map.values())
      list.sort((a, b) => a.score - b.score || a.device.hostname.localeCompare(b.device.hostname));
    return order
      .map((k) => ({ key: k, items: map.get(k) ?? [], total: totals.get(k) ?? 0 }))
      .filter((g) => g.total > 0);
  }, [visible, all, groupBy]);

  const filtersOn = Object.values(f).some(Boolean);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const openDevice = (id: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set('device', id);
      return next;
    });
  const selectedEvals = all.filter((e) => selected.has(e.device.id));
  const selectedFailing = selectedEvals.filter((e) => e.failing.length > 0);

  const createTickets = async () => {
    const tickets = buildTickets(selectedFailing, {
      asOf: s.today,
      existing: s.tickets,
      ...(f.rule ? { ruleFilter: [f.rule] } : {}),
    });
    if (tickets.length === 0) {
      s.toast('Nothing new to raise: the selected failures already have open tickets.');
      return;
    }
    await s.addTickets(tickets);
    s.toast(
      `Created ${tickets.length} ticket${tickets.length > 1 ? 's' : ''}: ${tickets[0]?.id}${tickets.length > 1 ? ` to ${tickets[tickets.length - 1]?.id}` : ''}.`,
    );
    setSelected(new Set());
  };

  const exportSelection = () => {
    const rows = (selectedEvals.length ? selectedEvals : visible).map((e) => [
      e.device.hostname,
      e.device.serial,
      e.device.assignedUser ?? '',
      e.device.location,
      e.device.department,
      `${e.device.osName} ${e.device.osVersion}`,
      e.score,
      BAND_LABEL[e.band],
      e.failing.map((c) => c.ruleId).join(' '),
      e.device.lastCheckIn,
    ]);
    downloadText(
      `cedarline-devices-${asOf}.csv`,
      toCsv([
        [
          'Hostname',
          'Serial',
          'User',
          'Location',
          'Department',
          'OS',
          'Score',
          'Band',
          'Failing rules',
          'Last check-in',
        ],
        ...rows,
      ]),
    );
  };

  return (
    <>
      <PageHead
        kicker="02 · Fleet"
        title="Fleet heat grid"
        sub="One tile per device, worst first. Hue is the posture band and brightness the score within it. Click a tile for checks, history and fixes."
        actions={
          <>
            <div className="seg" role="group" aria-label="View">
              <button aria-pressed={view === 'grid'} onClick={() => setView('grid')}>
                Grid
              </button>
              <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
                Table
              </button>
            </div>
            <button className="btn" onClick={exportSelection}>
              Export {selected.size ? 'selection' : 'view'} CSV
            </button>
          </>
        }
      />

      <Panel
        title="Filters"
        meta={`${visible.length} of ${all.length} devices`}
        actions={
          filtersOn ? (
            <button className="btn btn-sm btn-ghost" onClick={() => setParams({}, { replace: true })}>
              Clear filters
            </button>
          ) : undefined
        }
        flush
      >
        <div className="filters">
          <label className="field">
            <span>Search</span>
            <input
              className="input"
              type="search"
              placeholder="Hostname, user, serial"
              value={f.q}
              onChange={(e) => setFilter('q', e.target.value)}
            />
          </label>
          <label className="field">
            <span>Location</span>
            <select
              className="select"
              value={f.location}
              onChange={(e) => setFilter('location', e.target.value)}
            >
              <option value="">All locations</option>
              {LOCATIONS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Department</span>
            <select
              className="select"
              value={f.department}
              onChange={(e) => setFilter('department', e.target.value)}
            >
              <option value="">All departments</option>
              {DEPARTMENTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>OS</span>
            <select
              className="select"
              value={f.platform}
              onChange={(e) => setFilter('platform', e.target.value)}
            >
              <option value="">All platforms</option>
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Failing rule</span>
            <select className="select" value={f.rule} onChange={(e) => setFilter('rule', e.target.value)}>
              <option value="">Any</option>
              {RULES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Band</span>
            <select className="select" value={f.band} onChange={(e) => setFilter('band', e.target.value)}>
              <option value="">All bands</option>
              {BANDS.map((b) => (
                <option key={b} value={b}>
                  {BAND_LABEL[b]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Panel>

      <div style={{ height: 12 }} />

      {view === 'grid' ? (
        <Panel
          title="Devices"
          meta={
            <span className="legend" aria-hidden="true">
              {BANDS.map((b) => (
                <span key={b}>
                  <i
                    style={{
                      background: heatColor({ healthy: 95, watch: 80, 'at-risk': 60, critical: 30 }[b]),
                    }}
                  />
                  {BAND_LABEL[b]}
                </span>
              ))}
            </span>
          }
          actions={
            <div className="row">
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <span>Group</span>
                <select
                  className="select"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as GroupBy)}
                  style={{ height: 28 }}
                >
                  <option value="location">Location</option>
                  <option value="department">Department</option>
                  <option value="platform">Platform</option>
                </select>
              </label>
              <button
                className={`btn btn-sm ${selectMode ? 'btn-warn' : ''}`}
                aria-pressed={selectMode}
                onClick={() => setSelectMode((m) => !m)}
              >
                {selectMode ? 'Selecting: click tiles' : 'Select devices'}
              </button>
            </div>
          }
          flush
        >
          {visible.length === 0 ? (
            <Empty title="No devices match these filters">Clear a filter to see more of the fleet.</Empty>
          ) : (
            groups.map((g) => (
              <div className="heat-group" key={g.key}>
                <div className="heat-label">
                  <span>{g.key}</span>
                  <span className="mono dim">
                    {g.items.length === g.total ? g.total : `${g.items.length} of ${g.total}`}
                    {g.items.length > 0 &&
                      ` · avg ${(g.items.reduce((a, e) => a + e.score, 0) / g.items.length).toFixed(1)}`}
                  </span>
                </div>
                <div className="heat-tiles">
                  {g.items.map((e) => (
                    <button
                      key={e.device.id}
                      className="tile"
                      data-band={e.band}
                      style={{ ['--heat' as string]: heatColor(e.score) }}
                      title={`${e.device.hostname} · ${e.score} · ${e.failing.map((c) => c.ruleId).join(' ') || 'compliant'}`}
                      aria-label={`${e.device.hostname}, score ${e.score}, ${BAND_LABEL[e.band]}, ${e.failing.length} failing`}
                      aria-pressed={selectMode ? selected.has(e.device.id) : undefined}
                      onClick={() => (selectMode ? toggle(e.device.id) : openDevice(e.device.id))}
                    />
                  ))}
                  {g.items.length === 0 && <span className="small dim">No matches here</span>}
                </div>
              </div>
            ))
          )}
        </Panel>
      ) : (
        <Panel title="Devices" meta={`${visible.length} shown`} flush>
          {visible.length === 0 ? (
            <Empty title="No devices match these filters" />
          ) : (
            <div className="table-wrap" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        className="checkbox"
                        aria-label="Select all shown devices"
                        checked={visible.length > 0 && visible.every((e) => selected.has(e.device.id))}
                        onChange={(ev) =>
                          setSelected(
                            ev.target.checked ? new Set(visible.map((e) => e.device.id)) : new Set(),
                          )
                        }
                      />
                    </th>
                    <th>Hostname</th>
                    <th>User</th>
                    <th className="hide-sm">Location</th>
                    <th className="hide-sm">OS</th>
                    <th className="num">Score</th>
                    <th>Band</th>
                    <th>Failing</th>
                    <th className="num hide-sm">Check-in</th>
                  </tr>
                </thead>
                <tbody>
                  {[...visible]
                    .sort((a, b) => a.score - b.score || a.device.hostname.localeCompare(b.device.hostname))
                    .map((e) => (
                      <tr key={e.device.id}>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox"
                            aria-label={`Select ${e.device.hostname}`}
                            checked={selected.has(e.device.id)}
                            onChange={() => toggle(e.device.id)}
                          />
                        </td>
                        <td>
                          <button className="row-link" onClick={() => openDevice(e.device.id)}>
                            {e.device.hostname}
                          </button>
                        </td>
                        <td className="small">
                          {e.device.assignedUser ?? <span className="dim">Unassigned</span>}
                          {e.device.userStatus === 'departed' && (
                            <span className="delta-down"> (departed)</span>
                          )}
                        </td>
                        <td className="small hide-sm">{e.device.location}</td>
                        <td className="small hide-sm">
                          {e.device.osName} {e.device.osVersion}
                        </td>
                        <td className="num mono">{e.score}</td>
                        <td>
                          <BandChip band={e.band} />
                        </td>
                        <td className="mono small">
                          {e.failing.map((c) => c.ruleId).join(' ') || <span className="dim">none</span>}
                        </td>
                        <td className="num mono small hide-sm">{daysBetween(e.device.lastCheckIn, asOf)}d</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {(selected.size > 0 || selectMode) && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <span className="mono">{selected.size} selected</span>
          <span className="small dim">{selectedFailing.length} with failures</span>
          <button className="btn btn-primary" onClick={createTickets} disabled={selectedFailing.length === 0}>
            Create remediation tickets{f.rule ? ` for ${f.rule}` : ''}
          </button>
          <button
            className="btn"
            onClick={() =>
              setSelected(new Set(visible.filter((e) => e.failing.length > 0).map((e) => e.device.id)))
            }
          >
            Select all failing in view
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => setSelected(new Set())}
            disabled={selected.size === 0}
          >
            Clear
          </button>
          <Link to="/tickets" className="small" style={{ marginLeft: 'auto' }}>
            View tickets
          </Link>
        </div>
      )}
    </>
  );
}
