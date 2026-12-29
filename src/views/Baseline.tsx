import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PageHead, Panel } from '../components/ui';
import { RULES, defaultRuleConfigs, resolveConfigs } from '../domain/rules';
import { SEVERITY_PENALTY, evaluateFleet } from '../domain/scoring';
import { SEVERITIES, type RuleConfig, type Severity } from '../domain/types';
import { SEVERITY_LABEL, deltaClass, fmtDelta, fmtScore } from '../lib/format';
import { useStore } from '../state/store';

export default function Baseline() {
  const s = useStore();
  const configs = useMemo(() => resolveConfigs(s.rules), [s.rules]);
  const ev = s.current?.evaluation;
  const { current, exceptions, exceptionsAsOf } = s;
  const defaultScore = useMemo(
    () =>
      current
        ? evaluateFleet(current.snapshot.devices, [], exceptions, {
            asOf: current.snapshot.takenAt,
            exceptionsAsOf,
          }).score
        : 0,
    [current, exceptions, exceptionsAsOf],
  );
  const changed = RULES.some((r) => {
    const c = configs.get(r.id);
    return (
      c &&
      (!c.enabled || c.severity !== r.defaultSeverity || (r.threshold && c.threshold !== r.threshold.default))
    );
  });

  const update = (ruleId: string, patch: Partial<RuleConfig>) => {
    const next = [...configs.values()].map((c) => (c.ruleId === ruleId ? { ...c, ...patch } : c));
    void s.setRules(next);
  };

  return (
    <>
      <PageHead
        kicker="08 · Baseline"
        title="Security baseline"
        sub="The rules every device is measured against. Turn rules on or off, change their severity or thresholds, and every score, trend point and report recomputes immediately."
        actions={
          <button
            className="btn"
            disabled={!changed}
            onClick={async () => {
              await s.setRules(defaultRuleConfigs());
              s.toast('Baseline restored to Cedarline defaults.');
            }}
          >
            Restore defaults
          </button>
        }
      />
      <div className="grid g-12" style={{ marginBottom: 12 }}>
        <Panel title="Fleet score with this baseline" className="span-4">
          <div className="kpi">
            <span className="kpi-value">{ev ? fmtScore(ev.score) : '...'}</span>
            <span className={`kpi-note num ${deltaClass((ev?.score ?? 0) - defaultScore)}`}>
              {changed
                ? `${fmtDelta((ev?.score ?? 0) - defaultScore)} vs default baseline (${fmtScore(defaultScore)})`
                : 'Default baseline'}
            </span>
          </div>
        </Panel>
        <Panel title="Scoring" className="span-8">
          <p className="small muted" style={{ margin: 0 }}>
            Each device starts at 100. Every failing check removes points by severity:{' '}
            {SEVERITIES.map((sv) => `${SEVERITY_LABEL[sv].toLowerCase()} ${SEVERITY_PENALTY[sv]}`).join(', ')}
            . Excepted and not-applicable checks remove nothing. Bands: healthy 90+, watch 70 to 89, at risk
            50 to 69, critical under 50. The fleet score is the mean of device scores.
          </p>
        </Panel>
      </div>
      <Panel
        title="Rules"
        meta={`${[...configs.values()].filter((c) => c.enabled).length} of ${RULES.length} enabled`}
        flush
      >
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>On</th>
                <th>Rule</th>
                <th>Severity</th>
                <th>Threshold</th>
                <th className="num">Failing now</th>
                <th className="hide-sm">Maps to</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map((r) => {
                const c = configs.get(r.id);
                if (!c) return null;
                const stat = ev?.ruleStats.find((x) => x.ruleId === r.id);
                return (
                  <tr key={r.id} style={c.enabled ? undefined : { opacity: 0.55 }}>
                    <td>
                      <label className="toggle">
                        <input
                          type="checkbox"
                          checked={c.enabled}
                          aria-label={`Enable ${r.id} ${r.name}`}
                          onChange={(e) => update(r.id, { enabled: e.target.checked })}
                        />
                        <span />
                      </label>
                    </td>
                    <td>
                      <Link to={`/rules/${r.id}`} className="mono">
                        {r.id}
                      </Link>{' '}
                      {r.name}
                      <div className="small dim">{r.summary}</div>
                    </td>
                    <td>
                      <select
                        className="select"
                        aria-label={`Severity for ${r.id}`}
                        value={c.severity}
                        onChange={(e) => update(r.id, { severity: e.target.value as Severity })}
                        style={{ height: 28 }}
                      >
                        {SEVERITIES.map((sv) => (
                          <option key={sv} value={sv}>
                            {SEVERITY_LABEL[sv]}
                            {sv === r.defaultSeverity ? ' (default)' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {r.threshold ? (
                        <label className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                          <input
                            className="input mono"
                            type="number"
                            min={r.threshold.min}
                            max={r.threshold.max}
                            value={c.threshold ?? r.threshold.default}
                            aria-label={`${r.threshold.label} for ${r.id}`}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) update(r.id, { threshold: v });
                            }}
                            style={{ width: 72, height: 28 }}
                          />
                          <span className="small dim">{r.threshold.unit}</span>
                        </label>
                      ) : (
                        <span className="dim small">none</span>
                      )}
                    </td>
                    <td className="num mono" style={{ color: stat?.failing ? 'var(--amber)' : undefined }}>
                      {stat ? stat.failing : 'off'}
                    </td>
                    <td className="small mono hide-sm" style={{ maxWidth: 260 }}>
                      {r.frameworks.map((f) => `${f.framework === 'HIPAA' ? '' : 'CIS '}${f.id}`).join(' · ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
