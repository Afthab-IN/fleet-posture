import { formatShort } from '../domain/dates';
import { BAND_LABEL } from '../domain/scoring';
import type { CheckStatus, ExceptionStatus, Platform, ScoreBand, Severity } from '../domain/types';

export const PLATFORM_LABEL: Record<Platform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  ipados: 'iPadOS',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'Pass',
  fail: 'Fail',
  excepted: 'Excepted',
  na: 'N/A',
};

export const EXCEPTION_LABEL: Record<ExceptionStatus, string> = {
  active: 'Active',
  expiring: 'Expiring',
  expired: 'Expired',
  revoked: 'Revoked',
  scheduled: 'Scheduled',
};

export const bandLabel = (b: ScoreBand) => BAND_LABEL[b];

export function fmtScore(n: number): string {
  return n.toFixed(1);
}

export function fmtDelta(n: number, digits = 1): string {
  if (Math.abs(n) < 0.05) return '±0';
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`;
}

export function deltaClass(n: number, higherIsBetter = true): string {
  if (Math.abs(n) < 0.05) return 'delta-flat';
  return n > 0 === higherIsBetter ? 'delta-up' : 'delta-down';
}

export const shortDate = (iso: string) => formatShort(iso);
export const longDate = (iso: string) => formatShort(iso, true);

export function pct(n: number): string {
  return `${n.toFixed(1)}%`;
}
