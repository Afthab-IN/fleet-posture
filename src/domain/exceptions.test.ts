import { describe, expect, it } from 'vitest';
import {
  activeExceptionIndex,
  exceptionStatus,
  isExceptionInForce,
  validateExceptionRequest,
  type ExceptionRequest,
} from './exceptions';
import type { PolicyException } from './types';

const base: PolicyException = {
  id: 'EX-1',
  deviceId: 'D1',
  hostname: 'H1',
  ruleId: 'OS-01',
  reason: 'Analyzer software certified on Windows 10 only',
  compensatingControl: 'Isolated VLAN',
  requestedBy: 'Marcus Oyelaran',
  approver: 'Renee Calloway',
  createdAt: '2026-11-01',
  expiresOn: '2027-01-31',
};

describe('exception status over time', () => {
  it('moves from scheduled to active to expiring to expired', () => {
    expect(exceptionStatus(base, '2026-10-31')).toBe('scheduled');
    expect(exceptionStatus(base, '2026-11-01')).toBe('active');
    expect(exceptionStatus(base, '2027-01-17')).toBe('expiring'); // 14 days left
    expect(exceptionStatus(base, '2027-01-16')).toBe('active'); // 15 days left
    expect(exceptionStatus(base, '2027-01-31')).toBe('expiring');
    expect(exceptionStatus(base, '2027-02-01')).toBe('expired');
  });
  it('revocation wins from the revocation date', () => {
    const r = { ...base, revokedAt: '2026-12-10' };
    expect(exceptionStatus(r, '2026-12-09')).toBe('active');
    expect(exceptionStatus(r, '2026-12-10')).toBe('revoked');
    expect(isExceptionInForce(r, '2026-12-10')).toBe(false);
  });
  it('the index keeps the longest-running in-force exception per device and rule', () => {
    const idx = activeExceptionIndex(
      [
        base,
        { ...base, id: 'EX-2', expiresOn: '2027-03-01' },
        { ...base, id: 'EX-3', expiresOn: '2026-12-01' },
      ],
      '2026-12-30',
    );
    expect(idx.get('D1|OS-01')?.id).toBe('EX-2');
    expect(idx.size).toBe(1);
  });
});

describe('exception request validation', () => {
  const req: ExceptionRequest = {
    deviceId: 'D2',
    ruleId: 'FW-01',
    reason: 'Vendor imaging tool needs inbound SMB during migration week',
    compensatingControl: 'Device on isolated bench VLAN',
    requestedBy: 'Lena Park',
    approver: 'Dana Whitfield',
    expiresOn: '2027-02-15',
  };
  const ctx = { asOf: '2026-12-30', severity: 'medium' as const, existing: [base] };

  it('accepts a complete, bounded request', () => {
    expect(validateExceptionRequest(req, ctx)).toEqual({});
  });
  it('requires a real reason and a compensating control', () => {
    const e = validateExceptionRequest({ ...req, reason: 'because', compensatingControl: '' }, ctx);
    expect(e.reason).toBeDefined();
    expect(e.compensatingControl).toBeDefined();
  });
  it('enforces segregation of duties, case-insensitively', () => {
    expect(validateExceptionRequest({ ...req, approver: 'lena park' }, ctx).approver).toMatch(/segregation/);
  });
  it('requires the Security Officer for critical rules', () => {
    const e = validateExceptionRequest({ ...req, ruleId: 'ENC-01' }, { ...ctx, severity: 'critical' });
    expect(e.approver).toMatch(/Privacy & Security Officer/);
    expect(
      validateExceptionRequest(
        { ...req, ruleId: 'ENC-01', approver: 'Renee Calloway' },
        { ...ctx, severity: 'critical' },
      ),
    ).toEqual({});
  });
  it('rejects past expiry and expiry beyond the severity limit', () => {
    expect(validateExceptionRequest({ ...req, expiresOn: '2026-12-30' }, ctx).expiresOn).toMatch(/future/);
    // 2026-12-30 + 180 days = 2027-06-28 is the last allowed day for a medium rule.
    expect(validateExceptionRequest({ ...req, expiresOn: '2027-06-28' }, ctx)).toEqual({});
    expect(validateExceptionRequest({ ...req, expiresOn: '2027-06-29' }, ctx).expiresOn).toMatch(/180 days/);
  });
  it('caps critical exceptions at 90 days', () => {
    const crit = { ...ctx, severity: 'critical' as const };
    const ok = validateExceptionRequest(
      { ...req, approver: 'Renee Calloway', expiresOn: '2027-03-30' },
      crit,
    );
    const tooLong = validateExceptionRequest(
      { ...req, approver: 'Renee Calloway', expiresOn: '2027-03-31' },
      crit,
    );
    expect(ok.expiresOn).toBeUndefined();
    expect(tooLong.expiresOn).toMatch(/90 days/);
  });
  it('blocks a duplicate in-force exception for the same device and rule', () => {
    const e = validateExceptionRequest(
      { ...req, deviceId: 'D1', ruleId: 'OS-01', approver: 'Renee Calloway' },
      { ...ctx, severity: 'critical' },
    );
    expect(e.ruleId).toMatch(/already/);
  });
  it('allows a new exception once the previous one has expired', () => {
    const e = validateExceptionRequest(
      { ...req, deviceId: 'D1', ruleId: 'OS-01', approver: 'Renee Calloway', expiresOn: '2027-03-01' },
      { asOf: '2027-02-02', severity: 'critical', existing: [base] },
    );
    expect(e).toEqual({});
  });
});
