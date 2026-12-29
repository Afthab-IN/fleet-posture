import { round1, type FleetEvaluation } from './scoring';
import type { DeviceEvaluation, ScoreBand } from './types';

export interface DeviceDrift {
  id: string;
  hostname: string;
  location: string;
  from: number;
  to: number;
  bandFrom: ScoreBand;
  bandTo: ScoreBand;
  /** Rules failing in B that were not failing in A. */
  newFailures: string[];
  /** Rules failing in A that are no longer failing in B (fixed or excepted). */
  resolved: string[];
}

export interface RuleDrift {
  ruleId: string;
  from: number;
  to: number;
  delta: number;
}

export interface DriftReport {
  fromAsOf: string;
  toAsOf: string;
  scoreFrom: number;
  scoreTo: number;
  scoreDelta: number;
  added: DeviceEvaluation[];
  removed: DeviceEvaluation[];
  /** Devices with at least one new failure, worst score drop first. */
  worsened: DeviceDrift[];
  /** Devices with fixes and no new failures, biggest gain first. */
  improved: DeviceDrift[];
  unchanged: number;
  fixedChecks: number;
  newFailedChecks: number;
  rules: RuleDrift[];
}

const failingSet = (e: DeviceEvaluation) => new Set(e.failing.map((c) => c.ruleId));

/** Compare two evaluated snapshots: what got worse, what got fixed, what arrived, what left. */
export function diffFleets(a: FleetEvaluation, b: FleetEvaluation): DriftReport {
  const added: DeviceEvaluation[] = [];
  const removed: DeviceEvaluation[] = [];
  const worsened: DeviceDrift[] = [];
  const improved: DeviceDrift[] = [];
  let unchanged = 0;
  let fixedChecks = 0;
  let newFailedChecks = 0;

  for (const eb of b.devices) {
    const ea = a.byId.get(eb.device.id);
    if (!ea) {
      added.push(eb);
      continue;
    }
    const fa = failingSet(ea);
    const fb = failingSet(eb);
    const newFailures = [...fb].filter((r) => !fa.has(r)).sort();
    const resolved = [...fa].filter((r) => !fb.has(r)).sort();
    fixedChecks += resolved.length;
    newFailedChecks += newFailures.length;
    const drift: DeviceDrift = {
      id: eb.device.id,
      hostname: eb.device.hostname,
      location: eb.device.location,
      from: ea.score,
      to: eb.score,
      bandFrom: ea.band,
      bandTo: eb.band,
      newFailures,
      resolved,
    };
    if (newFailures.length > 0) worsened.push(drift);
    else if (resolved.length > 0) improved.push(drift);
    else unchanged += 1;
  }
  for (const ea of a.devices) if (!b.byId.has(ea.device.id)) removed.push(ea);

  worsened.sort((x, y) => x.to - x.from - (y.to - y.from) || x.hostname.localeCompare(y.hostname));
  improved.sort((x, y) => y.to - y.from - (x.to - x.from) || x.hostname.localeCompare(y.hostname));
  added.sort((x, y) => x.device.hostname.localeCompare(y.device.hostname));
  removed.sort((x, y) => x.device.hostname.localeCompare(y.device.hostname));

  const ruleIds = new Set([...a.ruleStats.map((r) => r.ruleId), ...b.ruleStats.map((r) => r.ruleId)]);
  const rules: RuleDrift[] = [...ruleIds].map((ruleId) => {
    const from = a.ruleStats.find((r) => r.ruleId === ruleId)?.failing ?? 0;
    const to = b.ruleStats.find((r) => r.ruleId === ruleId)?.failing ?? 0;
    return { ruleId, from, to, delta: to - from };
  });

  return {
    fromAsOf: a.asOf,
    toAsOf: b.asOf,
    scoreFrom: a.score,
    scoreTo: b.score,
    scoreDelta: round1(b.score - a.score),
    added,
    removed,
    worsened,
    improved,
    unchanged,
    fixedChecks,
    newFailedChecks,
    rules,
  };
}

export interface HistoryPoint {
  asOf: string;
  snapshotId: string;
  score: number | null;
  newFailures: string[];
  resolved: string[];
  event: 'first-seen' | 'changed' | 'steady' | 'absent' | 'gone';
}

/** One device's score and changes across a series of evaluated snapshots (oldest first). */
export function deviceHistory(
  deviceId: string,
  series: readonly { snapshotId: string; evaluation: FleetEvaluation }[],
): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  let prev: DeviceEvaluation | undefined;
  let seen = false;
  for (const { snapshotId, evaluation } of series) {
    const cur = evaluation.byId.get(deviceId);
    if (!cur) {
      out.push({
        asOf: evaluation.asOf,
        snapshotId,
        score: null,
        newFailures: [],
        resolved: [],
        event: seen ? 'gone' : 'absent',
      });
      prev = undefined;
      continue;
    }
    if (!prev) {
      out.push({
        asOf: evaluation.asOf,
        snapshotId,
        score: cur.score,
        newFailures: cur.failing.map((c) => c.ruleId),
        resolved: [],
        event: seen ? 'changed' : 'first-seen',
      });
    } else {
      const fa = failingSet(prev);
      const fb = failingSet(cur);
      const newFailures = [...fb].filter((r) => !fa.has(r));
      const resolved = [...fa].filter((r) => !fb.has(r));
      out.push({
        asOf: evaluation.asOf,
        snapshotId,
        score: cur.score,
        newFailures,
        resolved,
        event: newFailures.length || resolved.length ? 'changed' : 'steady',
      });
    }
    seen = true;
    prev = cur;
  }
  return out;
}
