import { daysBetween } from './dates';
import { findRelease, isHomeEdition } from './os';
import type { DeviceRecord, FrameworkRef, RuleConfig, Severity } from './types';

export type RuleCategory =
  'Encryption' | 'Patching' | 'Protection' | 'Configuration' | 'Access' | 'Inventory';

export interface ThresholdSpec {
  default: number;
  min: number;
  max: number;
  unit: string;
  label: string;
}

export interface RuleOutcome {
  /** "na" when the rule does not apply or the data needed is missing. */
  status: 'pass' | 'fail' | 'na';
  observed: string;
  expected: string;
}

export interface RuleContext {
  /** The date the device data represents. */
  asOf: string;
  threshold: number;
}

export interface RuleDefinition {
  id: string;
  name: string;
  category: RuleCategory;
  defaultSeverity: Severity;
  summary: string;
  /** Why it matters for a clinic, in plain words. */
  why: string;
  threshold?: ThresholdSpec;
  frameworks: FrameworkRef[];
  /** Device fields the rule reads. If any is unknown on a device, the rule is "na". */
  inputs: (keyof DeviceRecord)[];
  evaluate(device: DeviceRecord, ctx: RuleContext): RuleOutcome;
}

/** Tablets lock faster than laptops regardless of the laptop threshold (CIS 4.3 suggests 2 minutes). */
export const TABLET_LOCK_MAX_MINUTES = 5;

const HIPAA = (id: string, title: string): FrameworkRef => ({ framework: 'HIPAA', id, title });
const CIS = (id: string, title: string): FrameworkRef => ({ framework: 'CIS v8', id, title });

const na = (observed: string): RuleOutcome => ({ status: 'na', observed, expected: 'Not applicable' });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const ENCRYPTION_TEXT: Record<DeviceRecord['encryption'], string> = {
  encrypted: 'Encrypted',
  encrypting: 'Encryption in progress',
  suspended: 'Protection suspended',
  off: 'Not encrypted',
  unsupported: 'Edition cannot enforce encryption',
};

export const RULES: readonly RuleDefinition[] = [
  {
    id: 'ENC-01',
    name: 'Disk encryption on',
    category: 'Encryption',
    defaultSeverity: 'critical',
    summary: 'BitLocker, FileVault, LUKS or iPadOS Data Protection is fully on.',
    why: 'A lost or stolen laptop without encryption is a reportable breach of every chart that was cached on it. With encryption it is usually not a breach at all (HIPAA safe harbor).',
    frameworks: [
      HIPAA('164.312(a)(2)(iv)', 'Encryption and decryption'),
      HIPAA('164.312(e)(2)(ii)', 'Encryption (transmission security)'),
      CIS('3.6', 'Encrypt data on end-user devices'),
    ],
    inputs: ['encryption'],
    evaluate: (d) => ({
      status: d.encryption === 'encrypted' ? 'pass' : 'fail',
      observed: ENCRYPTION_TEXT[d.encryption],
      expected: 'Fully encrypted',
    }),
  },
  {
    id: 'ENC-02',
    name: 'Recovery key escrowed',
    category: 'Encryption',
    defaultSeverity: 'high',
    summary: 'The disk recovery key is stored in the directory or MDM, not only on a sticky note.',
    why: 'If the key is not escrowed, a failed update or a forgotten password turns an encrypted laptop into permanent data loss, and IT cannot unlock it for a legal hold.',
    frameworks: [
      HIPAA('164.312(a)(2)(ii)', 'Emergency access procedure'),
      HIPAA('164.308(a)(7)(ii)(A)', 'Data backup plan'),
      CIS('3.6', 'Encrypt data on end-user devices'),
    ],
    inputs: ['recoveryKeyEscrowed', 'encryption'],
    evaluate: (d) => {
      if (d.platform === 'ipados' || d.platform === 'linux') return na('Key managed by platform');
      if (d.encryption === 'off' || d.encryption === 'unsupported') return na('Disk not encrypted');
      return {
        status: d.recoveryKeyEscrowed ? 'pass' : 'fail',
        observed: d.recoveryKeyEscrowed ? 'Key escrowed' : 'No escrowed key',
        expected: 'Key escrowed to directory or MDM',
      };
    },
  },
  {
    id: 'PAT-01',
    name: 'OS updates current',
    category: 'Patching',
    defaultSeverity: 'high',
    summary: 'The last operating system update was installed recently.',
    why: 'Attackers weaponise published patches within days. A device that has not taken an update in a month is exposed to everything fixed since.',
    threshold: { default: 30, min: 7, max: 90, unit: 'days', label: 'Max days since last update' },
    frameworks: [
      HIPAA('164.308(a)(1)(ii)(B)', 'Risk management'),
      CIS('7.3', 'Perform automated operating system patch management'),
    ],
    inputs: ['lastPatchedAt'],
    evaluate: (d, ctx) => {
      const age = daysBetween(d.lastPatchedAt, ctx.asOf);
      return {
        status: age <= ctx.threshold ? 'pass' : 'fail',
        observed: `Last update ${plural(age, 'day')} ago`,
        expected: `Within ${ctx.threshold} days`,
      };
    },
  },
  {
    id: 'PAT-02',
    name: 'Critical patches within grace',
    category: 'Patching',
    defaultSeverity: 'critical',
    summary: 'No security update rated Critical has been pending longer than the grace period.',
    why: 'Critical patches close holes that allow remote takeover. One unpatched front-desk PC is enough to start a ransomware outbreak across a clinic network.',
    threshold: { default: 14, min: 0, max: 30, unit: 'days', label: 'Grace period for critical patches' },
    frameworks: [
      HIPAA('164.308(a)(1)(ii)(B)', 'Risk management'),
      HIPAA('164.308(a)(5)(ii)(B)', 'Protection from malicious software'),
      CIS('7.3', 'Perform automated operating system patch management'),
      CIS('7.4', 'Perform automated application patch management'),
    ],
    inputs: ['missingCriticalPatches'],
    evaluate: (d, ctx) => {
      const n = d.missingCriticalPatches;
      const expected = ctx.threshold === 0 ? 'None pending' : `None pending over ${ctx.threshold} days`;
      if (n === 0) return { status: 'pass', observed: 'None pending', expected };
      const count = `${n} critical ${n === 1 ? 'patch' : 'patches'} pending`;
      // An unknown age is treated as overdue: the safe assumption for an auditor.
      const age = d.oldestMissingPatchDays;
      if (age === null) return { status: 'fail', observed: `${count}, age unknown`, expected };
      return {
        status: age > ctx.threshold ? 'fail' : 'pass',
        observed: `${count}, oldest ${plural(age, 'day')}`,
        expected,
      };
    },
  },
  {
    id: 'OS-01',
    name: 'Supported OS version',
    category: 'Patching',
    defaultSeverity: 'critical',
    summary:
      'The OS release still receives security updates from its vendor (or is inside the N-2 policy window).',
    why: 'An out-of-support OS gets no fixes at all. Every new vulnerability stays open forever, and auditors treat it as a known, accepted risk unless it has a documented exception.',
    frameworks: [
      HIPAA('164.308(a)(1)(ii)(B)', 'Risk management'),
      CIS('2.2', 'Ensure authorized software is currently supported'),
    ],
    inputs: ['osName', 'osVersion'],
    evaluate: (d, ctx) => {
      const release = findRelease(d.platform, d.osName, d.osVersion);
      if (!release) {
        return {
          status: 'fail',
          observed: `${d.osName} ${d.osVersion} not in catalogue`,
          expected: 'A supported release',
        };
      }
      const supported = ctx.asOf <= release.endOfSupport;
      return {
        status: supported ? 'pass' : 'fail',
        observed: supported
          ? `${release.label}, supported to ${release.endOfSupport}`
          : `${release.label}, support ended ${release.endOfSupport}`,
        expected: 'A supported release',
      };
    },
  },
  {
    id: 'MDM-01',
    name: 'Enrolled in device management',
    category: 'Inventory',
    defaultSeverity: 'high',
    summary: 'The device is enrolled in the MDM/UEM and receives policy.',
    why: 'An unmanaged device cannot be wiped if stolen, does not get configuration baselines, and its posture is only as good as the last time someone looked at it.',
    frameworks: [
      HIPAA('164.310(d)(1)', 'Device and media controls'),
      CIS('1.1', 'Establish and maintain detailed enterprise asset inventory'),
      CIS('4.1', 'Establish and maintain a secure configuration process'),
    ],
    inputs: ['mdmEnrolled'],
    evaluate: (d) => ({
      status: d.mdmEnrolled ? 'pass' : 'fail',
      observed: d.mdmEnrolled ? 'Enrolled' : 'Not enrolled',
      expected: 'Enrolled',
    }),
  },
  {
    id: 'EDR-01',
    name: 'Endpoint protection healthy',
    category: 'Protection',
    defaultSeverity: 'critical',
    summary: 'The EDR/antivirus agent is installed, running and has fresh signatures.',
    why: 'Endpoint protection is the control that stops or flags ransomware before it encrypts the shared drive. A stopped agent gives the attacker a quiet machine.',
    threshold: { default: 3, min: 1, max: 14, unit: 'days', label: 'Max signature age' },
    frameworks: [
      HIPAA('164.308(a)(5)(ii)(B)', 'Protection from malicious software'),
      CIS('10.1', 'Deploy and maintain anti-malware software'),
      CIS('10.2', 'Configure automatic anti-malware signature updates'),
    ],
    inputs: ['edr', 'edrSignatureAgeDays'],
    evaluate: (d, ctx) => {
      if (d.platform === 'ipados') return na('Sandboxed platform, covered by MDM');
      const expected = `Running, signatures under ${ctx.threshold + 1} days old`;
      if (d.edr === 'missing') return { status: 'fail', observed: 'Agent not installed', expected };
      if (d.edr === 'disabled') return { status: 'fail', observed: 'Agent disabled', expected };
      const fresh = d.edrSignatureAgeDays <= ctx.threshold;
      return {
        status: d.edr === 'healthy' && fresh ? 'pass' : 'fail',
        observed: `${d.edr === 'healthy' ? 'Running' : 'Out of date'}, signatures ${plural(d.edrSignatureAgeDays, 'day')} old`,
        expected,
      };
    },
  },
  {
    id: 'FW-01',
    name: 'Host firewall on',
    category: 'Configuration',
    defaultSeverity: 'medium',
    summary: 'The built-in host firewall is enabled for every network profile.',
    why: 'Clinic laptops join hotel, home and conference Wi-Fi. The host firewall is the only thing between them and every other device on that network.',
    frameworks: [
      HIPAA('164.312(a)(1)', 'Access control'),
      HIPAA('164.312(e)(1)', 'Transmission security'),
      CIS('4.5', 'Implement and manage a firewall on end-user devices'),
    ],
    inputs: ['firewallEnabled'],
    evaluate: (d) => {
      if (d.firewallEnabled === null || d.platform === 'ipados') return na('No user-managed firewall');
      return {
        status: d.firewallEnabled ? 'pass' : 'fail',
        observed: d.firewallEnabled ? 'On' : 'Off',
        expected: 'On',
      };
    },
  },
  {
    id: 'LCK-01',
    name: 'Automatic screen lock',
    category: 'Configuration',
    defaultSeverity: 'medium',
    summary: 'The screen locks after a short idle period.',
    why: 'Exam rooms and front desks are shared spaces. An unlocked screen shows the next patient (or visitor) whatever chart was open.',
    threshold: { default: 15, min: 1, max: 30, unit: 'min', label: 'Max idle minutes' },
    frameworks: [
      HIPAA('164.312(a)(2)(iii)', 'Automatic logoff'),
      CIS('4.3', 'Configure automatic session locking on enterprise assets'),
    ],
    inputs: ['screenLockMinutes'],
    evaluate: (d, ctx) => {
      const limit =
        d.deviceType === 'tablet' ? Math.min(ctx.threshold, TABLET_LOCK_MAX_MINUTES) : ctx.threshold;
      const expected = `${limit} min or less`;
      if (d.screenLockMinutes === null) return { status: 'fail', observed: 'No lock enforced', expected };
      return {
        status: d.screenLockMinutes <= limit ? 'pass' : 'fail',
        observed: `${d.screenLockMinutes} min`,
        expected,
      };
    },
  },
  {
    id: 'ADM-01',
    name: 'No unmanaged local admins',
    category: 'Access',
    defaultSeverity: 'high',
    summary: 'No local administrator accounts beyond the managed break-glass account.',
    why: 'Everyday admin rights let malware install itself and switch off protection. They also make it impossible to say who changed what on the machine.',
    threshold: { default: 0, min: 0, max: 3, unit: 'accounts', label: 'Max extra admin accounts' },
    frameworks: [
      HIPAA('164.308(a)(4)(ii)(B)', 'Access authorization'),
      HIPAA('164.312(a)(1)', 'Access control'),
      CIS('5.4', 'Restrict administrator privileges to dedicated administrator accounts'),
    ],
    inputs: ['localAdmins'],
    evaluate: (d, ctx) => {
      if (d.platform === 'ipados') return na('No local accounts');
      const n = d.localAdmins.length;
      return {
        status: n <= ctx.threshold ? 'pass' : 'fail',
        observed: n === 0 ? 'None' : `${plural(n, 'account')}: ${d.localAdmins.join(', ')}`,
        expected: ctx.threshold === 0 ? 'None' : `At most ${ctx.threshold}`,
      };
    },
  },
  {
    id: 'CHK-01',
    name: 'Checked in recently',
    category: 'Inventory',
    defaultSeverity: 'high',
    summary: 'The management agent reported in within the allowed window.',
    why: 'If a device has gone quiet, every other check on this page is stale. It may be lost, stolen or sitting in a drawer with patient data on it.',
    threshold: { default: 14, min: 1, max: 60, unit: 'days', label: 'Max days since check-in' },
    frameworks: [
      HIPAA('164.312(b)', 'Audit controls'),
      HIPAA('164.310(d)(1)', 'Device and media controls'),
      CIS('1.2', 'Address unauthorized assets'),
    ],
    inputs: ['lastCheckIn'],
    evaluate: (d, ctx) => {
      const age = daysBetween(d.lastCheckIn, ctx.asOf);
      return {
        status: age <= ctx.threshold ? 'pass' : 'fail',
        observed: age <= 0 ? 'Today' : `${plural(age, 'day')} ago`,
        expected: `Within ${ctx.threshold} days`,
      };
    },
  },
  {
    id: 'OWN-01',
    name: 'Owned by an active employee',
    category: 'Access',
    defaultSeverity: 'high',
    summary: 'The device is assigned to a current employee or a named shared role.',
    why: 'Devices still assigned to people who left are the classic offboarding gap: cached email, saved EHR sessions and no one accountable for the hardware.',
    frameworks: [
      HIPAA('164.308(a)(3)(ii)(C)', 'Termination procedures'),
      HIPAA('164.310(d)(2)(iii)', 'Accountability'),
      CIS('1.1', 'Establish and maintain detailed enterprise asset inventory'),
    ],
    inputs: ['assignedUser', 'userStatus'],
    evaluate: (d) => {
      if (d.userStatus === 'departed') {
        return {
          status: 'fail',
          observed: `Assigned to departed employee ${d.assignedUser ?? ''}`.trim(),
          expected: 'Active owner',
        };
      }
      if (d.userStatus === 'unassigned' || !d.assignedUser) {
        return { status: 'fail', observed: 'No owner on record', expected: 'Active owner' };
      }
      return { status: 'pass', observed: d.assignedUser, expected: 'Active owner' };
    },
  },
  {
    id: 'EDN-01',
    name: 'Business edition of Windows',
    category: 'Configuration',
    defaultSeverity: 'high',
    summary:
      'Windows devices run Pro or Enterprise so they can join the directory and take BitLocker policy.',
    why: 'Windows Home cannot join the domain, cannot be managed by group policy and cannot enforce BitLocker. It usually means someone bought a laptop at a store.',
    frameworks: [
      CIS('4.1', 'Establish and maintain a secure configuration process'),
      HIPAA('164.310(d)(1)', 'Device and media controls'),
    ],
    inputs: ['osName'],
    evaluate: (d) => {
      if (d.platform !== 'windows') return na('Not Windows');
      const home = isHomeEdition(d.osName);
      return { status: home ? 'fail' : 'pass', observed: d.osName, expected: 'Pro or Enterprise edition' };
    },
  },
  {
    id: 'HW-01',
    name: 'Hardware under warranty',
    category: 'Inventory',
    defaultSeverity: 'low',
    summary: 'The hardware warranty has not expired.',
    why: 'Out-of-warranty hardware fails more, takes longer to fix and is often too old for the next OS. It belongs in the refresh budget, not on a nurse’s cart.',
    frameworks: [CIS('1.1', 'Establish and maintain detailed enterprise asset inventory')],
    inputs: ['warrantyEnd'],
    evaluate: (d, ctx) => {
      const left = daysBetween(ctx.asOf, d.warrantyEnd);
      return {
        status: left >= 0 ? 'pass' : 'fail',
        observed: left >= 0 ? `Until ${d.warrantyEnd}` : `Expired ${d.warrantyEnd}`,
        expected: 'Active warranty',
      };
    },
  },
];

export const RULES_BY_ID: ReadonlyMap<string, RuleDefinition> = new Map(RULES.map((r) => [r.id, r]));

export function getRule(id: string): RuleDefinition {
  const rule = RULES_BY_ID.get(id);
  if (!rule) throw new Error(`Unknown rule ${id}`);
  return rule;
}

export function defaultRuleConfigs(): RuleConfig[] {
  return RULES.map((r) => ({
    ruleId: r.id,
    enabled: true,
    severity: r.defaultSeverity,
    ...(r.threshold ? { threshold: r.threshold.default } : {}),
  }));
}

/** Merge stored overrides over defaults, clamping thresholds into the allowed range. */
export function resolveConfigs(overrides: readonly RuleConfig[]): Map<string, RuleConfig> {
  const map = new Map<string, RuleConfig>();
  for (const base of defaultRuleConfigs()) map.set(base.ruleId, base);
  for (const o of overrides) {
    const rule = RULES_BY_ID.get(o.ruleId);
    if (!rule) continue;
    const merged: RuleConfig = { ...o };
    if (rule.threshold) {
      const t = o.threshold ?? rule.threshold.default;
      merged.threshold = Math.min(rule.threshold.max, Math.max(rule.threshold.min, Math.round(t)));
    } else {
      delete merged.threshold;
    }
    map.set(o.ruleId, merged);
  }
  return map;
}

/** Run one rule against one device, honouring unknown fields from partial imports. */
export function runRule(rule: RuleDefinition, device: DeviceRecord, ctx: RuleContext): RuleOutcome {
  const unknown = device.unknownFields;
  if (unknown && rule.inputs.some((f) => unknown.includes(f))) {
    return { status: 'na', observed: 'Not in the imported data', expected: 'Not evaluated' };
  }
  return rule.evaluate(device, ctx);
}
