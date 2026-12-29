import { diffFleets, type DriftReport } from './drift';
import { exceptionStatus } from './exceptions';
import { getRule } from './rules';
import { round1, ruleRisk, type FleetEvaluation } from './scoring';
import { LOCATIONS, type Location, type PolicyException, type Severity } from './types';

export interface TrendPoint {
  snapshotId: string;
  asOf: string;
  score: number;
  compliantPct: number;
  critical: number;
  devices: number;
}

export function trendOf(
  series: readonly { snapshotId: string; evaluation: FleetEvaluation }[],
): TrendPoint[] {
  return series.map(({ snapshotId, evaluation }) => ({
    snapshotId,
    asOf: evaluation.asOf,
    score: evaluation.score,
    compliantPct: evaluation.compliantPct,
    critical: evaluation.bands.critical,
    devices: evaluation.devices.length,
  }));
}

export interface TopRisk {
  ruleId: string;
  name: string;
  severity: Severity;
  failing: number;
  risk: number;
  /** HIPAA citations, for the leadership audience. */
  hipaa: string[];
}

export interface LocationRow {
  location: Location;
  devices: number;
  score: number;
  critical: number;
  atRisk: number;
}

export interface LeadershipReport {
  asOf: string;
  score: number;
  compliantPct: number;
  devices: number;
  bands: FleetEvaluation['bands'];
  topRisks: TopRisk[];
  locations: LocationRow[];
  drift: DriftReport | null;
  exceptions: { active: number; expiring: number; expired: number };
}

/** Everything the one-page leadership report needs, computed from evaluated snapshots. */
export function buildReport(
  current: FleetEvaluation,
  baseline: FleetEvaluation | null,
  exceptions: readonly PolicyException[],
  exceptionsAsOf: string,
): LeadershipReport {
  const topRisks: TopRisk[] = current.ruleStats
    .filter((s) => s.failing > 0)
    .map((s) => {
      const rule = getRule(s.ruleId);
      return {
        ruleId: s.ruleId,
        name: rule.name,
        severity: s.severity,
        failing: s.failing,
        risk: ruleRisk(s),
        hipaa: rule.frameworks.filter((f) => f.framework === 'HIPAA').map((f) => f.id),
      };
    })
    .sort((a, b) => b.risk - a.risk || b.failing - a.failing)
    .slice(0, 5);

  const locations: LocationRow[] = LOCATIONS.map((location) => {
    const devs = current.devices.filter((d) => d.device.location === location);
    const total = devs.reduce((s, d) => s + d.score, 0);
    return {
      location,
      devices: devs.length,
      score: devs.length ? round1(total / devs.length) : 0,
      critical: devs.filter((d) => d.band === 'critical').length,
      atRisk: devs.filter((d) => d.band === 'at-risk').length,
    };
  }).filter((r) => r.devices > 0);

  const counts = { active: 0, expiring: 0, expired: 0 };
  for (const ex of exceptions) {
    const s = exceptionStatus(ex, exceptionsAsOf);
    if (s === 'active') counts.active += 1;
    else if (s === 'expiring') counts.expiring += 1;
    else if (s === 'expired') counts.expired += 1;
  }

  return {
    asOf: current.asOf,
    score: current.score,
    compliantPct: current.compliantPct,
    devices: current.devices.length,
    bands: current.bands,
    topRisks,
    locations,
    drift: baseline ? diffFleets(baseline, current) : null,
    exceptions: counts,
  };
}
