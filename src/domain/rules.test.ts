import { describe, expect, it } from 'vitest';
import { AS_OF, makeDevice } from './fixtures';
import {
  RULES,
  TABLET_LOCK_MAX_MINUTES,
  defaultRuleConfigs,
  getRule,
  resolveConfigs,
  runRule,
} from './rules';
import type { DeviceRecord } from './types';

const run = (id: string, over: Partial<DeviceRecord>, threshold?: number, asOf = AS_OF) => {
  const rule = getRule(id);
  return runRule(rule, makeDevice(over), { asOf, threshold: threshold ?? rule.threshold?.default ?? 0 });
};

describe('baseline catalogue', () => {
  it('has unique ids, a playbook-worthy summary and at least one framework mapping per rule', () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RULES) {
      expect(r.frameworks.length).toBeGreaterThan(0);
      expect(r.inputs.length).toBeGreaterThan(0);
    }
  });

  it('maps the HIPAA safeguards the brief calls out', () => {
    const cites = (id: string) => getRule(id).frameworks.map((f) => f.id);
    expect(cites('ENC-01')).toContain('164.312(a)(2)(iv)');
    expect(cites('EDR-01')).toContain('164.308(a)(5)(ii)(B)');
    expect(cites('CHK-01')).toContain('164.312(b)');
    expect(cites('LCK-01')).toContain('164.312(a)(2)(iii)');
  });

  it('a compliant device passes or is not applicable for every rule', () => {
    for (const r of RULES) {
      const out = runRule(r, makeDevice(), { asOf: AS_OF, threshold: r.threshold?.default ?? 0 });
      expect(out.status, r.id).toBe('pass');
    }
  });
});

describe('ENC-01 disk encryption', () => {
  it.each(['off', 'suspended', 'encrypting', 'unsupported'] as const)('fails when %s', (state) => {
    expect(run('ENC-01', { encryption: state }).status).toBe('fail');
  });
  it('explains a suspended volume in plain words', () => {
    expect(run('ENC-01', { encryption: 'suspended' }).observed).toBe('Protection suspended');
  });
});

describe('ENC-02 recovery key', () => {
  it('fails when an encrypted Windows disk has no escrowed key', () => {
    expect(run('ENC-02', { recoveryKeyEscrowed: false }).status).toBe('fail');
  });
  it('is not applicable when the disk is not encrypted (ENC-01 already fails)', () => {
    expect(run('ENC-02', { encryption: 'off', recoveryKeyEscrowed: false }).status).toBe('na');
  });
  it('is not applicable on iPadOS and Linux', () => {
    expect(run('ENC-02', { platform: 'ipados', recoveryKeyEscrowed: false }).status).toBe('na');
    expect(run('ENC-02', { platform: 'linux', recoveryKeyEscrowed: false }).status).toBe('na');
  });
});

describe('PAT-01 update age', () => {
  it('passes on the threshold day and fails the day after', () => {
    expect(run('PAT-01', { lastPatchedAt: '2026-11-30' }).status).toBe('pass'); // 30 days
    expect(run('PAT-01', { lastPatchedAt: '2026-11-29' }).status).toBe('fail'); // 31 days
  });
  it('honours a custom threshold', () => {
    expect(run('PAT-01', { lastPatchedAt: '2026-12-10' }, 14).status).toBe('fail');
    expect(run('PAT-01', { lastPatchedAt: '2026-12-10' }, 21).status).toBe('pass');
  });
});

describe('PAT-02 critical patch grace period', () => {
  it('passes inside the grace period and fails once the oldest pending patch is older', () => {
    expect(run('PAT-02', { missingCriticalPatches: 2, oldestMissingPatchDays: 14 }).status).toBe('pass');
    expect(run('PAT-02', { missingCriticalPatches: 2, oldestMissingPatchDays: 15 }).status).toBe('fail');
  });
  it('treats an unknown patch age as overdue', () => {
    const out = run('PAT-02', { missingCriticalPatches: 1, oldestMissingPatchDays: null });
    expect(out.status).toBe('fail');
    expect(out.observed).toContain('age unknown');
  });
  it('with a zero-day grace period any pending critical patch fails', () => {
    expect(run('PAT-02', { missingCriticalPatches: 1, oldestMissingPatchDays: 1 }, 0).status).toBe('fail');
  });
});

describe('OS-01 supported release', () => {
  it('uses the real Windows 11 24H2 end of servicing date (Oct 13, 2026)', () => {
    expect(run('OS-01', { osVersion: '24H2' }, undefined, '2026-10-13').status).toBe('pass');
    expect(run('OS-01', { osVersion: '24H2' }, undefined, '2026-10-14').status).toBe('fail');
  });
  it('fails Windows 10 22H2 after Oct 14, 2025', () => {
    expect(run('OS-01', { osName: 'Windows 10 Pro', osVersion: '22H2' }).status).toBe('fail');
  });
  it('applies the N-2 policy to macOS by major version, ignoring minor versions', () => {
    expect(run('OS-01', { platform: 'macos', osName: 'macOS 15 Sequoia', osVersion: '15.7.2' }).status).toBe(
      'pass',
    );
    expect(run('OS-01', { platform: 'macos', osName: 'macOS 14 Sonoma', osVersion: '14.7' }).status).toBe(
      'fail',
    );
  });
  it('normalises Ubuntu point releases', () => {
    expect(run('OS-01', { platform: 'linux', osName: 'Ubuntu 22.04 LTS', osVersion: '22.04.5' }).status).toBe(
      'pass',
    );
    expect(run('OS-01', { platform: 'linux', osName: 'Ubuntu 20.04 LTS', osVersion: '20.04.6' }).status).toBe(
      'fail',
    );
  });
  it('fails closed on an OS it does not recognise', () => {
    const out = run('OS-01', { osName: 'Windows 7 Professional', osVersion: 'SP1' });
    expect(out.status).toBe('fail');
    expect(out.observed).toContain('not in catalogue');
  });
});

describe('EDR-01 endpoint protection', () => {
  it('fails when missing or disabled regardless of signature age', () => {
    expect(run('EDR-01', { edr: 'missing' }).status).toBe('fail');
    expect(run('EDR-01', { edr: 'disabled', edrSignatureAgeDays: 0 }).status).toBe('fail');
  });
  it('fails a running agent with signatures older than the threshold', () => {
    expect(run('EDR-01', { edrSignatureAgeDays: 3 }).status).toBe('pass');
    expect(run('EDR-01', { edrSignatureAgeDays: 4 }).status).toBe('fail');
  });
  it('fails an agent that reports itself out of date even with fresh signatures', () => {
    expect(run('EDR-01', { edr: 'outdated', edrSignatureAgeDays: 0 }).status).toBe('fail');
  });
  it('does not apply to iPadOS', () => {
    expect(run('EDR-01', { platform: 'ipados', edr: 'missing' }).status).toBe('na');
  });
});

describe('FW-01, LCK-01, ADM-01', () => {
  it('firewall off fails, null firewall is not applicable', () => {
    expect(run('FW-01', { firewallEnabled: false }).status).toBe('fail');
    expect(run('FW-01', { firewallEnabled: null }).status).toBe('na');
  });
  it('no enforced screen lock fails; the threshold is inclusive', () => {
    expect(run('LCK-01', { screenLockMinutes: null }).status).toBe('fail');
    expect(run('LCK-01', { screenLockMinutes: 15 }).status).toBe('pass');
    expect(run('LCK-01', { screenLockMinutes: 16 }).status).toBe('fail');
  });
  it('tablets are held to a tighter lock limit than laptops', () => {
    const tablet = { deviceType: 'tablet' as const, platform: 'ipados' as const };
    expect(run('LCK-01', { ...tablet, screenLockMinutes: TABLET_LOCK_MAX_MINUTES }).status).toBe('pass');
    expect(run('LCK-01', { ...tablet, screenLockMinutes: 10 }).status).toBe('fail');
  });
  it('counts extra local admin accounts against the threshold', () => {
    expect(run('ADM-01', { localAdmins: ['support'] }).status).toBe('fail');
    expect(run('ADM-01', { localAdmins: ['support'] }, 1).status).toBe('pass');
    expect(run('ADM-01', { localAdmins: ['support'] }).observed).toContain('support');
  });
});

describe('CHK-01, OWN-01, EDN-01, HW-01', () => {
  it('flags a device that has not checked in for 60 days', () => {
    const out = run('CHK-01', { lastCheckIn: '2026-10-31' });
    expect(out.status).toBe('fail');
    expect(out.observed).toBe('60 days ago');
  });
  it('fails devices assigned to departed employees or nobody', () => {
    expect(run('OWN-01', { userStatus: 'departed', assignedUser: 'Former Person' }).observed).toContain(
      'Former Person',
    );
    expect(run('OWN-01', { userStatus: 'departed' }).status).toBe('fail');
    expect(run('OWN-01', { userStatus: 'unassigned', assignedUser: null }).status).toBe('fail');
  });
  it('fails Windows Home and ignores non-Windows platforms', () => {
    expect(run('EDN-01', { osName: 'Windows 11 Home' }).status).toBe('fail');
    expect(run('EDN-01', { platform: 'macos', osName: 'macOS 27' }).status).toBe('na');
  });
  it('warranty expiring today still passes, yesterday fails', () => {
    expect(run('HW-01', { warrantyEnd: AS_OF }).status).toBe('pass');
    expect(run('HW-01', { warrantyEnd: '2026-12-29' }).status).toBe('fail');
  });
});

describe('partial data and configuration', () => {
  it('returns na when an input field was not in the import', () => {
    expect(run('ENC-01', { encryption: 'off', unknownFields: ['encryption'] }).status).toBe('na');
    expect(run('ENC-02', { unknownFields: ['encryption'] }).status).toBe('na');
    expect(run('FW-01', { firewallEnabled: false, unknownFields: ['encryption'] }).status).toBe('fail');
  });
  it('resolveConfigs merges overrides and clamps thresholds into range', () => {
    const map = resolveConfigs([
      { ruleId: 'PAT-01', enabled: true, severity: 'critical', threshold: 500 },
      { ruleId: 'LCK-01', enabled: false, severity: 'medium', threshold: 0 },
      { ruleId: 'NOPE-99', enabled: true, severity: 'low' },
    ]);
    expect(map.get('PAT-01')).toEqual({
      ruleId: 'PAT-01',
      enabled: true,
      severity: 'critical',
      threshold: 90,
    });
    expect(map.get('LCK-01')?.threshold).toBe(1);
    expect(map.get('LCK-01')?.enabled).toBe(false);
    expect(map.has('NOPE-99')).toBe(false);
    expect(map.size).toBe(defaultRuleConfigs().length);
  });
});
