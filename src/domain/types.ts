/** Core domain types for Fleet Posture. Pure data, no browser APIs. */

export const LOCATIONS = [
  'Asheville NC (HQ)',
  'Charlotte NC',
  'Durham NC',
  'Greenville SC',
  'Knoxville TN',
  'Roanoke VA',
  'Chattanooga TN',
  'Spartanburg SC',
  'Boone NC',
  'Remote (Revenue Cycle)',
] as const;
export type Location = (typeof LOCATIONS)[number];

export const DEPARTMENTS = [
  'Clinical',
  'Front Desk',
  'Billing & Revenue Cycle',
  'Care Coordination',
  'HR',
  'Finance',
  'IT',
  'Leadership',
] as const;
export type Department = (typeof DEPARTMENTS)[number];

export type Platform = 'windows' | 'macos' | 'linux' | 'ipados';
export const PLATFORMS: readonly Platform[] = ['windows', 'macos', 'linux', 'ipados'];

export type DeviceType = 'laptop' | 'desktop' | 'workstation' | 'tablet';

/** Disk encryption state as reported by the MDM agent. */
export type EncryptionState = 'encrypted' | 'encrypting' | 'suspended' | 'off' | 'unsupported';
export const ENCRYPTION_STATES: readonly EncryptionState[] = [
  'encrypted',
  'encrypting',
  'suspended',
  'off',
  'unsupported',
];

/** Endpoint protection (EDR / antivirus) agent state. */
export type EdrState = 'healthy' | 'outdated' | 'disabled' | 'missing';
export const EDR_STATES: readonly EdrState[] = ['healthy', 'outdated', 'disabled', 'missing'];

export type UserStatus = 'active' | 'departed' | 'unassigned';

/**
 * One endpoint as of a point in time (an MDM export row).
 * Dates are ISO calendar dates (YYYY-MM-DD) unless noted.
 */
export interface DeviceRecord {
  /** Stable key. The serial number for seeded and imported data. */
  id: string;
  hostname: string;
  serial: string;
  model: string;
  deviceType: DeviceType;
  assignedUser: string | null;
  userStatus: UserStatus;
  department: Department;
  location: Location;
  platform: Platform;
  /** Marketing name, e.g. "Windows 11 Pro", "macOS 15 Sequoia". */
  osName: string;
  /** Version or feature update, e.g. "23H2", "15.2". */
  osVersion: string;
  osBuild: string;
  /** Last time the management agent reported in (ISO date). */
  lastCheckIn: string;
  encryption: EncryptionState;
  /** Recovery key escrowed to the directory or MDM. */
  recoveryKeyEscrowed: boolean;
  /** Date of the last successfully installed OS update. */
  lastPatchedAt: string;
  missingCriticalPatches: number;
  /** Age in days of the oldest pending critical patch. Null when none are pending or unknown. */
  oldestMissingPatchDays: number | null;
  mdmEnrolled: boolean;
  edr: EdrState;
  /** Days since the EDR signature or engine last updated. */
  edrSignatureAgeDays: number;
  /** Host firewall on. Null where the platform has no user-managed firewall (iPadOS). */
  firewallEnabled: boolean | null;
  /** Idle minutes before the screen locks. Null when no lock is enforced. */
  screenLockMinutes: number | null;
  /** Local administrator accounts other than the managed break-glass account. */
  localAdmins: string[];
  warrantyEnd: string;
  /** First time the device appeared in inventory. */
  enrolledAt: string;
  /**
   * Fields the source did not report (an import with unmapped columns). Rules that depend on
   * them return "na" instead of guessing.
   */
  unknownFields?: (keyof DeviceRecord)[];
}

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

export type CheckStatus = 'pass' | 'fail' | 'excepted' | 'na';

export interface FrameworkRef {
  framework: 'HIPAA' | 'CIS v8';
  id: string;
  title: string;
}

export interface RuleConfig {
  ruleId: string;
  enabled: boolean;
  severity: Severity;
  /** Numeric threshold, when the rule has one. */
  threshold?: number;
}

export interface CheckResult {
  ruleId: string;
  status: CheckStatus;
  severity: Severity;
  /** What the device reported, in plain words. */
  observed: string;
  /** What the baseline expects. */
  expected: string;
  /** Exception id when status is "excepted". */
  exceptionId?: string;
}

export interface DeviceEvaluation {
  device: DeviceRecord;
  checks: CheckResult[];
  score: number;
  band: ScoreBand;
  failing: CheckResult[];
}

export type ScoreBand = 'healthy' | 'watch' | 'at-risk' | 'critical';

export interface PolicyException {
  id: string;
  deviceId: string;
  hostname: string;
  ruleId: string;
  reason: string;
  compensatingControl: string;
  requestedBy: string;
  approver: string;
  /** ISO date the exception was approved. */
  createdAt: string;
  /** ISO date, inclusive: the exception covers this whole day. */
  expiresOn: string;
  revokedAt?: string;
}

export type ExceptionStatus = 'active' | 'expiring' | 'expired' | 'revoked' | 'scheduled';

export interface Snapshot {
  id: string;
  /** ISO date the data represents. */
  takenAt: string;
  label: string;
  source: 'seed' | 'import';
  devices: DeviceRecord[];
}

export type TicketStatus = 'open' | 'in-progress' | 'resolved';
export type TicketPriority = 'P1' | 'P2' | 'P3' | 'P4';

export interface Ticket {
  id: string;
  createdAt: string;
  deviceId: string;
  hostname: string;
  assignedUser: string | null;
  location: Location;
  ruleIds: string[];
  title: string;
  description: string;
  priority: TicketPriority;
  assignee: string;
  status: TicketStatus;
  dueOn: string;
}
