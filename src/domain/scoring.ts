import { activeExceptionIndex } from './exceptions';
import { RULES, resolveConfigs, runRule } from './rules';
import type {
  CheckResult,
  DeviceEvaluation,
  DeviceRecord,
  PolicyException,
  RuleConfig,
  ScoreBand,
  Severity,
} from './types';

/**
 * Points removed from a device's 100-point score for each failing check.
 * One critical failure drops a device straight into "at risk": an unencrypted laptop is never
 * "mostly fine" because everything else passes.
 */
export const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 40,
  high: 15,
  medium: 6,
  low: 2,
};

export const BAND_FLOORS: readonly (readonly [ScoreBand, number])[] = [
  ['healthy', 90],
  ['watch', 70],
  ['at-risk', 50],
  ['critical', 0],
];

export const BAND_LABEL: Record<ScoreBand, string> = {
  healthy: 'Healthy',
  watch: 'Watch',
  'at-risk': 'At risk',
  critical: 'Critical',
};

export function bandFor(score: number): ScoreBand {
  for (const [band, floor] of BAND_FLOORS) if (score >= floor) return band;
  return 'critical';
}

export function scoreFromChecks(checks: readonly CheckResult[]): number {
  const penalty = checks.reduce(
    (sum, c) => (c.status === 'fail' ? sum + SEVERITY_PENALTY[c.severity] : sum),
    0,
  );
  return Math.max(0, 100 - penalty);
}

export interface EvalContext {
  /** Date the device facts represent (the snapshot date). */
  asOf: string;
  /** Date used to decide whether exceptions are in force. Defaults to asOf. */
  exceptionsAsOf?: string;
}

export function evaluateDevice(
  device: DeviceRecord,
  configs: ReadonlyMap<string, RuleConfig>,
  exceptionIndex: ReadonlyMap<string, PolicyException>,
  ctx: EvalContext,
): DeviceEvaluation {
  const checks: CheckResult[] = [];
  for (const rule of RULES) {
    const cfg = configs.get(rule.id);
    if (!cfg || !cfg.enabled) continue;
    const outcome = runRule(rule, device, {
      asOf: ctx.asOf,
      threshold: cfg.threshold ?? rule.threshold?.default ?? 0,
    });
    const result: CheckResult = { ruleId: rule.id, severity: cfg.severity, ...outcome };
    if (outcome.status === 'fail') {
      const ex = exceptionIndex.get(`${device.id}|${rule.id}`);
      if (ex) {
        result.status = 'excepted';
        result.exceptionId = ex.id;
      }
    }
    checks.push(result);
  }
  const score = scoreFromChecks(checks);
  return { device, checks, score, band: bandFor(score), failing: checks.filter((c) => c.status === 'fail') };
}

export interface RuleStat {
  ruleId: string;
  severity: Severity;
  applicable: number;
  failing: number;
  excepted: number;
  passRate: number;
}

export interface FleetEvaluation {
  asOf: string;
  devices: DeviceEvaluation[];
  byId: Map<string, DeviceEvaluation>;
  /** Mean device score, one decimal. 0 when the fleet is empty. */
  score: number;
  /** Share of devices with no failing checks, 0 to 100. */
  compliantPct: number;
  bands: Record<ScoreBand, number>;
  ruleStats: RuleStat[];
  failingChecks: number;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function evaluateFleet(
  devices: readonly DeviceRecord[],
  overrides: readonly RuleConfig[],
  exceptions: readonly PolicyException[],
  ctx: EvalContext,
): FleetEvaluation {
  const configs = resolveConfigs(overrides);
  const exIndex = activeExceptionIndex(exceptions, ctx.exceptionsAsOf ?? ctx.asOf);
  const evals = devices.map((d) => evaluateDevice(d, configs, exIndex, ctx));
  const bands: Record<ScoreBand, number> = { healthy: 0, watch: 0, 'at-risk': 0, critical: 0 };
  let total = 0;
  let compliant = 0;
  let failingChecks = 0;
  for (const e of evals) {
    bands[e.band] += 1;
    total += e.score;
    if (e.failing.length === 0) compliant += 1;
    failingChecks += e.failing.length;
  }
  const ruleStats: RuleStat[] = [];
  for (const rule of RULES) {
    const cfg = configs.get(rule.id);
    if (!cfg?.enabled) continue;
    let applicable = 0;
    let failing = 0;
    let excepted = 0;
    for (const e of evals) {
      const c = e.checks.find((x) => x.ruleId === rule.id);
      if (!c || c.status === 'na') continue;
      applicable += 1;
      if (c.status === 'fail') failing += 1;
      if (c.status === 'excepted') excepted += 1;
    }
    ruleStats.push({
      ruleId: rule.id,
      severity: cfg.severity,
      applicable,
      failing,
      excepted,
      passRate: applicable === 0 ? 100 : round1(((applicable - failing - excepted) / applicable) * 100),
    });
  }
  return {
    asOf: ctx.asOf,
    devices: evals,
    byId: new Map(evals.map((e) => [e.device.id, e])),
    score: evals.length === 0 ? 0 : round1(total / evals.length),
    compliantPct: evals.length === 0 ? 0 : round1((compliant / evals.length) * 100),
    bands,
    ruleStats,
    failingChecks,
  };
}

/** Risk weight of a rule across the fleet: failing devices times its severity penalty. */
export function ruleRisk(stat: RuleStat): number {
  return stat.failing * SEVERITY_PENALTY[stat.severity];
}
