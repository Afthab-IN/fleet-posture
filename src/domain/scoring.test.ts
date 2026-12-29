import { describe, expect, it } from 'vitest';
import { AS_OF, makeDevice } from './fixtures';
import { SEVERITY_PENALTY, bandFor, evaluateFleet, scoreFromChecks } from './scoring';
import type { CheckResult, PolicyException, RuleConfig } from './types';

const check = (severity: CheckResult['severity'], status: CheckResult['status'] = 'fail'): CheckResult => ({
  ruleId: 'X',
  severity,
  status,
  observed: '',
  expected: '',
});

describe('device score', () => {
  it('starts at 100 and subtracts the severity penalty for each failure', () => {
    expect(scoreFromChecks([])).toBe(100);
    expect(scoreFromChecks([check('critical')])).toBe(100 - SEVERITY_PENALTY.critical);
    expect(scoreFromChecks([check('high'), check('medium'), check('low')])).toBe(100 - 15 - 6 - 2);
  });
  it('ignores passing, excepted and not-applicable checks', () => {
    expect(
      scoreFromChecks([check('critical', 'pass'), check('critical', 'excepted'), check('high', 'na')]),
    ).toBe(100);
  });
  it('never goes below zero', () => {
    expect(scoreFromChecks([check('critical'), check('critical'), check('critical')])).toBe(0);
  });
  it('one critical failure is enough to leave the healthy and watch bands', () => {
    expect(bandFor(scoreFromChecks([check('critical')]))).toBe('at-risk');
    expect(bandFor(scoreFromChecks([check('critical'), check('high')]))).toBe('critical');
  });
  it('band boundaries are inclusive at the floor', () => {
    expect(bandFor(90)).toBe('healthy');
    expect(bandFor(89)).toBe('watch');
    expect(bandFor(70)).toBe('watch');
    expect(bandFor(50)).toBe('at-risk');
    expect(bandFor(49)).toBe('critical');
  });
});

describe('fleet evaluation', () => {
  const good = makeDevice({ id: 'A', hostname: 'A' });
  const bad = makeDevice({ id: 'B', hostname: 'B', encryption: 'off', firewallEnabled: false });

  it('averages device scores and counts compliant devices', () => {
    const fleet = evaluateFleet([good, bad], [], [], { asOf: AS_OF });
    expect(fleet.byId.get('B')?.score).toBe(100 - 40 - 6);
    expect(fleet.score).toBe((100 + 54) / 2);
    expect(fleet.compliantPct).toBe(50);
    expect(fleet.bands).toEqual({ healthy: 1, watch: 0, 'at-risk': 1, critical: 0 });
    const enc = fleet.ruleStats.find((r) => r.ruleId === 'ENC-01');
    expect(enc).toMatchObject({ applicable: 2, failing: 1, excepted: 0, passRate: 50 });
  });

  it('returns zeroes for an empty fleet instead of NaN', () => {
    const fleet = evaluateFleet([], [], [], { asOf: AS_OF });
    expect(fleet.score).toBe(0);
    expect(fleet.compliantPct).toBe(0);
  });

  it('a disabled rule neither fails nor appears in rule stats', () => {
    const off: RuleConfig[] = [{ ruleId: 'ENC-01', enabled: false, severity: 'critical' }];
    const fleet = evaluateFleet([bad], off, [], { asOf: AS_OF });
    expect(fleet.byId.get('B')?.score).toBe(94);
    expect(fleet.ruleStats.some((r) => r.ruleId === 'ENC-01')).toBe(false);
  });

  it('a severity override changes the weight', () => {
    const fleet = evaluateFleet([bad], [{ ruleId: 'FW-01', enabled: true, severity: 'critical' }], [], {
      asOf: AS_OF,
    });
    expect(fleet.byId.get('B')?.score).toBe(20);
  });

  it('a threshold override changes the outcome', () => {
    const stale = makeDevice({ lastPatchedAt: '2026-12-01' }); // 29 days
    const strict = evaluateFleet(
      [stale],
      [{ ruleId: 'PAT-01', enabled: true, severity: 'high', threshold: 14 }],
      [],
      { asOf: AS_OF },
    );
    expect(strict.byId.get(stale.id)?.failing.map((c) => c.ruleId)).toEqual(['PAT-01']);
  });

  describe('exceptions', () => {
    const ex = (over: Partial<PolicyException> = {}): PolicyException => ({
      id: 'EX-1',
      deviceId: 'B',
      hostname: 'B',
      ruleId: 'ENC-01',
      reason: 'Vendor forbids encryption on the analyzer PC',
      compensatingControl: 'Locked room',
      requestedBy: 'Marcus Oyelaran',
      approver: 'Renee Calloway',
      createdAt: '2026-12-01',
      expiresOn: '2027-01-31',
      ...over,
    });

    it('an active exception turns the failure into "excepted" and restores the points', () => {
      const fleet = evaluateFleet([bad], [], [ex()], { asOf: AS_OF });
      const enc = fleet.byId.get('B')?.checks.find((c) => c.ruleId === 'ENC-01');
      expect(enc?.status).toBe('excepted');
      expect(enc?.exceptionId).toBe('EX-1');
      expect(fleet.byId.get('B')?.score).toBe(94);
      expect(fleet.ruleStats.find((r) => r.ruleId === 'ENC-01')?.excepted).toBe(1);
    });

    it('an expired exception stops counting automatically', () => {
      const fleet = evaluateFleet([bad], [], [ex({ expiresOn: '2026-12-29' })], { asOf: AS_OF });
      expect(fleet.byId.get('B')?.checks.find((c) => c.ruleId === 'ENC-01')?.status).toBe('fail');
    });

    it('the exception covers its whole expiry day', () => {
      const fleet = evaluateFleet([bad], [], [ex({ expiresOn: AS_OF })], { asOf: AS_OF });
      expect(fleet.byId.get('B')?.checks.find((c) => c.ruleId === 'ENC-01')?.status).toBe('excepted');
    });

    it('a revoked exception does not count, nor does one for another rule or device', () => {
      const fleet = evaluateFleet(
        [bad],
        [],
        [ex({ revokedAt: '2026-12-15' }), ex({ id: 'EX-2', ruleId: 'FW-01', deviceId: 'Z' })],
        {
          asOf: AS_OF,
        },
      );
      expect(
        fleet.byId
          .get('B')
          ?.failing.map((c) => c.ruleId)
          .sort(),
      ).toEqual(['ENC-01', 'FW-01']);
    });

    it('evaluates exceptions on a separate date from device facts (today vs export date)', () => {
      const fleet = evaluateFleet([bad], [], [ex({ expiresOn: '2027-01-05' })], {
        asOf: AS_OF,
        exceptionsAsOf: '2027-01-06',
      });
      expect(fleet.byId.get('B')?.checks.find((c) => c.ruleId === 'ENC-01')?.status).toBe('fail');
    });

    it('a passing check stays "pass" even if an exception exists for it', () => {
      const fleet = evaluateFleet([good], [], [ex({ deviceId: 'A' })], { asOf: AS_OF });
      expect(fleet.byId.get('A')?.checks.find((c) => c.ruleId === 'ENC-01')?.status).toBe('pass');
    });
  });
});
