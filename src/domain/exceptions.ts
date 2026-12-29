import { addDays, daysBetween, isIsoDate } from './dates';
import { RULES_BY_ID } from './rules';
import type { ExceptionStatus, PolicyException, Severity } from './types';

/** Days before expiry when an active exception is flagged as expiring. */
export const EXPIRING_WINDOW_DAYS = 14;

/** Maximum exception length by rule severity, in days. */
export const MAX_EXCEPTION_DAYS: Record<Severity, number> = {
  critical: 90,
  high: 180,
  medium: 180,
  low: 365,
};

/** Only this role may approve exceptions to critical rules. */
export const SECURITY_OFFICER = 'Renee Calloway';

export const APPROVERS = [
  { name: 'Renee Calloway', title: 'Privacy & Security Officer' },
  { name: 'Thomas Achebe', title: 'Chief Operating Officer' },
  { name: 'Dana Whitfield', title: 'IT Manager' },
] as const;

export function exceptionStatus(ex: PolicyException, asOf: string): ExceptionStatus {
  if (ex.revokedAt && ex.revokedAt <= asOf) return 'revoked';
  if (ex.createdAt > asOf) return 'scheduled';
  if (asOf > ex.expiresOn) return 'expired';
  if (daysBetween(asOf, ex.expiresOn) <= EXPIRING_WINDOW_DAYS) return 'expiring';
  return 'active';
}

/** True when the exception suppresses a failure on `asOf`. Expired, revoked and future ones do not. */
export function isExceptionInForce(ex: PolicyException, asOf: string): boolean {
  const s = exceptionStatus(ex, asOf);
  return s === 'active' || s === 'expiring';
}

/** Index in-force exceptions by "deviceId|ruleId". If several overlap, the one expiring last wins. */
export function activeExceptionIndex(
  exceptions: readonly PolicyException[],
  asOf: string,
): Map<string, PolicyException> {
  const map = new Map<string, PolicyException>();
  for (const ex of exceptions) {
    if (!isExceptionInForce(ex, asOf)) continue;
    const key = `${ex.deviceId}|${ex.ruleId}`;
    const existing = map.get(key);
    if (!existing || existing.expiresOn < ex.expiresOn) map.set(key, ex);
  }
  return map;
}

export interface ExceptionRequest {
  deviceId: string;
  ruleId: string;
  reason: string;
  compensatingControl: string;
  requestedBy: string;
  approver: string;
  expiresOn: string;
}

export type ExceptionErrors = Partial<Record<keyof ExceptionRequest, string>>;

/**
 * Validate an exception request against Cedarline's exception policy:
 * a real reason, a compensating control, segregation of duties, a bounded expiry,
 * and Security Officer sign-off for critical rules.
 */
export function validateExceptionRequest(
  req: ExceptionRequest,
  ctx: { asOf: string; severity: Severity; existing: readonly PolicyException[] },
): ExceptionErrors {
  const errors: ExceptionErrors = {};
  if (!req.deviceId) errors.deviceId = 'Choose a device.';
  if (!RULES_BY_ID.has(req.ruleId)) errors.ruleId = 'Choose a rule.';
  if (req.reason.trim().length < 20) errors.reason = 'Explain the business reason in at least 20 characters.';
  if (req.compensatingControl.trim().length < 10) {
    errors.compensatingControl = 'Describe the compensating control (at least 10 characters).';
  }
  if (!req.requestedBy.trim()) errors.requestedBy = 'Who is asking for this exception?';
  if (!req.approver.trim()) {
    errors.approver = 'Choose an approver.';
  } else if (req.approver.trim().toLowerCase() === req.requestedBy.trim().toLowerCase()) {
    errors.approver = 'The approver cannot be the requester (segregation of duties).';
  } else if (ctx.severity === 'critical' && req.approver !== SECURITY_OFFICER) {
    errors.approver = `Critical rules need approval from the Privacy & Security Officer (${SECURITY_OFFICER}).`;
  }
  const max = MAX_EXCEPTION_DAYS[ctx.severity];
  if (!isIsoDate(req.expiresOn)) {
    errors.expiresOn = 'Pick an expiry date.';
  } else if (req.expiresOn <= ctx.asOf) {
    errors.expiresOn = 'Expiry must be in the future.';
  } else if (req.expiresOn > addDays(ctx.asOf, max)) {
    errors.expiresOn = `A ${ctx.severity} rule can be excepted for at most ${max} days (until ${addDays(ctx.asOf, max)}).`;
  }
  if (
    !errors.deviceId &&
    !errors.ruleId &&
    ctx.existing.some(
      (e) => e.deviceId === req.deviceId && e.ruleId === req.ruleId && isExceptionInForce(e, ctx.asOf),
    )
  ) {
    errors.ruleId = 'This device already has an exception in force for this rule.';
  }
  return errors;
}
