import { toCsv } from './csv';
import { addDays, isIsoDate } from './dates';
import { findRelease, inferPlatform } from './os';
import { createRng } from './prng';
import { SITE_CODES } from './seed';
import {
  DEPARTMENTS,
  LOCATIONS,
  type Department,
  type DeviceRecord,
  type DeviceType,
  type EdrState,
  type EncryptionState,
  type Location,
  type UserStatus,
} from './types';

/** Device fields an MDM export can be mapped onto. */
export const IMPORT_FIELDS = [
  {
    key: 'hostname',
    label: 'Hostname',
    required: true,
    synonyms: ['hostname', 'device name', 'computer name', 'name', 'device', 'machine name', 'endpoint'],
  },
  {
    key: 'serial',
    label: 'Serial number',
    required: false,
    synonyms: ['serial', 'serial number', 'serialnumber', 'sn', 'hardware serial'],
  },
  {
    key: 'model',
    label: 'Model',
    required: false,
    synonyms: ['model', 'hardware model', 'device model', 'product'],
  },
  {
    key: 'assignedUser',
    label: 'Assigned user',
    required: false,
    synonyms: ['assigned user', 'user', 'primary user', 'owner', 'assigned to', 'user name', 'username'],
  },
  {
    key: 'userStatus',
    label: 'User status',
    required: false,
    synonyms: ['user status', 'employee status', 'employment status', 'hr status'],
  },
  {
    key: 'department',
    label: 'Department',
    required: true,
    synonyms: ['department', 'dept', 'team', 'business unit', 'cost center'],
  },
  {
    key: 'location',
    label: 'Location',
    required: true,
    synonyms: ['location', 'site', 'clinic', 'office', 'branch'],
  },
  {
    key: 'osName',
    label: 'OS name',
    required: true,
    synonyms: ['os', 'os name', 'operating system', 'platform', 'os edition'],
  },
  {
    key: 'osVersion',
    label: 'OS version',
    required: false,
    synonyms: ['os version', 'version', 'feature update', 'os release'],
  },
  {
    key: 'osBuild',
    label: 'OS build',
    required: false,
    synonyms: ['os build', 'build', 'build number', 'kernel'],
  },
  {
    key: 'deviceType',
    label: 'Device type',
    required: false,
    synonyms: ['device type', 'type', 'form factor', 'chassis'],
  },
  {
    key: 'lastCheckIn',
    label: 'Last check-in',
    required: true,
    synonyms: ['last check in', 'last checkin', 'last contact', 'last seen', 'last sync', 'last check-in'],
  },
  {
    key: 'encryption',
    label: 'Disk encryption',
    required: false,
    synonyms: [
      'encryption',
      'disk encryption',
      'bitlocker',
      'filevault',
      'encryption status',
      'bitlocker filevault status',
    ],
  },
  {
    key: 'recoveryKeyEscrowed',
    label: 'Recovery key escrowed',
    required: false,
    synonyms: ['recovery key escrowed', 'recovery key', 'key escrowed', 'escrowed', 'recovery key backed up'],
  },
  {
    key: 'lastPatchedAt',
    label: 'Last patched',
    required: false,
    synonyms: [
      'last patched',
      'last update installed',
      'last patch',
      'last update',
      'patched on',
      'last patch install',
    ],
  },
  {
    key: 'missingCriticalPatches',
    label: 'Missing critical patches',
    required: false,
    synonyms: [
      'missing critical patches',
      'critical updates pending',
      'pending critical updates',
      'missing critical',
      'critical patches missing',
    ],
  },
  {
    key: 'oldestMissingPatchDays',
    label: 'Oldest pending critical (days)',
    required: false,
    synonyms: [
      'oldest pending critical days',
      'oldest missing patch days',
      'oldest pending critical',
      'critical patch age',
    ],
  },
  {
    key: 'mdmEnrolled',
    label: 'MDM enrolled',
    required: false,
    synonyms: ['mdm enrolled', 'managed', 'enrolled', 'mdm', 'management state'],
  },
  {
    key: 'edr',
    label: 'EDR / AV state',
    required: false,
    synonyms: ['edr', 'av', 'antivirus', 'endpoint protection', 'edr status', 'defender status', 'av status'],
  },
  {
    key: 'edrSignatureAgeDays',
    label: 'Signature age (days)',
    required: false,
    synonyms: ['signature age', 'signature age days', 'definitions age', 'av signature age'],
  },
  {
    key: 'firewallEnabled',
    label: 'Firewall on',
    required: false,
    synonyms: ['firewall', 'firewall enabled', 'firewall status', 'host firewall'],
  },
  {
    key: 'screenLockMinutes',
    label: 'Screen lock (minutes)',
    required: false,
    synonyms: [
      'screen lock',
      'screen lock minutes',
      'auto lock',
      'autolock',
      'idle lock',
      'inactivity timeout',
    ],
  },
  {
    key: 'localAdmins',
    label: 'Local admin accounts',
    required: false,
    synonyms: ['local admins', 'local admin accounts', 'local administrators', 'admin accounts'],
  },
  {
    key: 'warrantyEnd',
    label: 'Warranty end',
    required: false,
    synonyms: ['warranty end', 'warranty expires', 'warranty expiry', 'warranty', 'warranty expiration'],
  },
  {
    key: 'enrolledAt',
    label: 'First enrolled',
    required: false,
    synonyms: ['first enrolled', 'enrolled at', 'enrollment date', 'first seen', 'enrolled on'],
  },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]['key'];
export type ColumnMapping = Record<ImportFieldKey, number | null>;

export interface RowIssue {
  /** Line number in the file (the header is line 1). */
  line: number;
  field: ImportFieldKey | 'row';
  severity: 'error' | 'warning';
  message: string;
  value?: string;
}

export interface ImportResult {
  devices: DeviceRecord[];
  issues: RowIssue[];
  rowsRead: number;
  rowsAccepted: number;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function emptyMapping(): ColumnMapping {
  return Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, null])) as ColumnMapping;
}

/** Guess which column feeds which field. Exact synonym matches win, then partial matches. */
export function suggestMapping(headers: readonly string[]): ColumnMapping {
  const mapping = emptyMapping();
  const used = new Set<number>();
  const normalised = headers.map(norm);
  for (const pass of ['exact', 'partial'] as const) {
    for (const field of IMPORT_FIELDS) {
      if (mapping[field.key] !== null) continue;
      const idx = normalised.findIndex((h, i) => {
        if (used.has(i) || h === '') return false;
        return field.synonyms.some((syn) => {
          const s = norm(syn);
          return pass === 'exact' ? h === s : s.length > 3 && (h.startsWith(`${s} `) || h.endsWith(` ${s}`));
        });
      });
      if (idx >= 0) {
        mapping[field.key] = idx;
        used.add(idx);
      }
    }
  }
  return mapping;
}

export function missingRequired(mapping: ColumnMapping): ImportFieldKey[] {
  return IMPORT_FIELDS.filter((f) => f.required && mapping[f.key] === null).map((f) => f.key);
}

/* ---------------------------------------- parsers ---------------------------------------- */

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const bad = <T>(message: string): Parsed<T> => ({ ok: false, message });

export function parseDate(raw: string): Parsed<string> {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return isIsoDate(iso) ? ok(iso) : bad(`"${raw}" is not a real date`);
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) {
    const year = (m[3] ?? '').length === 2 ? `20${m[3]}` : (m[3] ?? '');
    const iso = `${year}-${(m[1] ?? '').padStart(2, '0')}-${(m[2] ?? '').padStart(2, '0')}`;
    return isIsoDate(iso) ? ok(iso) : bad(`"${raw}" is not a real date (expected MM/DD/YYYY)`);
  }
  return bad(`"${raw}" is not a date (use YYYY-MM-DD or MM/DD/YYYY)`);
}

export function parseBool(raw: string): Parsed<boolean> {
  const s = norm(raw);
  if (['yes', 'y', 'true', '1', 'on', 'enabled', 'enrolled', 'managed', 'escrowed', 'compliant'].includes(s))
    return ok(true);
  if (
    [
      'no',
      'n',
      'false',
      '0',
      'off',
      'disabled',
      'not enrolled',
      'unmanaged',
      'not escrowed',
      'none',
    ].includes(s)
  )
    return ok(false);
  return bad(`"${raw}" is not yes or no`);
}

export function parseCount(raw: string): Parsed<number> {
  const s = raw.trim();
  if (s === '') return ok(0);
  if (!/^\d+$/.test(s)) return bad(`"${raw}" is not a whole number`);
  return ok(Number(s));
}

export function parseEncryption(raw: string): Parsed<EncryptionState> {
  const s = norm(raw);
  if (/(in progress|encrypting|pending)/.test(s)) return ok('encrypting');
  if (/suspend/.test(s)) return ok('suspended');
  if (/(not supported|unsupported|n a|not capable)/.test(s)) return ok('unsupported');
  if (/(not encrypted|decrypted|^off$|^none$|^no$|unencrypted|disabled|^false$)/.test(s)) return ok('off');
  if (/(encrypted|^on$|^yes$|protection on|enabled|^true$|filevault on)/.test(s)) return ok('encrypted');
  return bad(`"${raw}" is not a known encryption state`);
}

export function parseEdr(raw: string): Parsed<EdrState> {
  const s = norm(raw);
  if (/(out of date|outdated|stale|old signatures)/.test(s)) return ok('outdated');
  if (/(not installed|missing|^none$|absent|^$)/.test(s)) return ok('missing');
  if (/(disabled|stopped|^off$|inactive)/.test(s)) return ok('disabled');
  if (/(healthy|active|running|protected|^ok$|^on$|up to date)/.test(s)) return ok('healthy');
  return bad(`"${raw}" is not a known protection state`);
}

export function parseLock(raw: string): Parsed<number | null> {
  const s = norm(raw);
  if (['never', 'none', 'off', 'not set', 'disabled', ''].includes(s)) return ok(null);
  const m = /^(\d+)\s*(m|min|mins|minutes|s|sec|secs|seconds)?$/.exec(s);
  if (!m) return bad(`"${raw}" is not a lock timeout`);
  const n = Number(m[1]);
  return ok(m[2] && m[2].startsWith('s') ? Math.ceil(n / 60) : n);
}

export function parseAdmins(raw: string): string[] {
  const s = raw.trim();
  if (['', 'none', 'n/a', '-', '0'].includes(s.toLowerCase())) return [];
  if (/^\d+$/.test(s)) return Array.from({ length: Number(s) }, (_, i) => `unnamed-admin-${i + 1}`);
  return s
    .split(/[;|,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const LOCATION_ALIASES: [RegExp, Location][] = [
  [/^(avl|asheville|hq|headquarters)/, 'Asheville NC (HQ)'],
  [/^(clt|charlotte)/, 'Charlotte NC'],
  [/^(dur|durham)/, 'Durham NC'],
  [/^(gsp|greenville)/, 'Greenville SC'],
  [/^(knx|knoxville)/, 'Knoxville TN'],
  [/^(roa|roanoke)/, 'Roanoke VA'],
  [/^(cha|chattanooga)/, 'Chattanooga TN'],
  [/^(spa|spartanburg)/, 'Spartanburg SC'],
  [/^(boo|boone)/, 'Boone NC'],
  [/^(rem|remote|home office|wfh)/, 'Remote (Revenue Cycle)'],
];

export function parseLocation(raw: string): Parsed<Location> {
  const s = norm(raw);
  const exact = LOCATIONS.find((l) => norm(l) === s);
  if (exact) return ok(exact);
  for (const [re, loc] of LOCATION_ALIASES) if (re.test(s)) return ok(loc);
  return bad(`Unknown site "${raw}". Known sites: ${Object.values(SITE_CODES).join(', ')}`);
}

const DEPARTMENT_ALIASES: [RegExp, Department][] = [
  [/(clinical|nursing|nurse|physician|provider|medical|ma$)/, 'Clinical'],
  [/(front desk|reception|patient access|registration)/, 'Front Desk'],
  [/(billing|revenue|rcm|rev cycle|coding)/, 'Billing & Revenue Cycle'],
  [/(care coord|case manage|care management)/, 'Care Coordination'],
  [/(^hr$|human resources|people)/, 'HR'],
  [/(finance|accounting)/, 'Finance'],
  [/(^it$|information technology|tech)/, 'IT'],
  [/(leadership|executive|admin office|c suite)/, 'Leadership'],
];

export function parseDepartment(raw: string): Parsed<Department> {
  const s = norm(raw);
  const exact = DEPARTMENTS.find((d) => norm(d) === s);
  if (exact) return ok(exact);
  for (const [re, dep] of DEPARTMENT_ALIASES) if (re.test(s)) return ok(dep);
  return bad(`Unknown department "${raw}"`);
}

export function parseUserStatus(raw: string): Parsed<UserStatus | null> {
  const s = norm(raw);
  if (s === '') return ok(null);
  if (/(active|current|employed)/.test(s) && !/inactive/.test(s)) return ok('active');
  if (/(terminated|departed|left|leaver|inactive|separated|former)/.test(s)) return ok('departed');
  if (/(unassigned|spare|stock|loaner)/.test(s)) return ok('unassigned');
  return bad(`"${raw}" is not a known user status`);
}

function parseDeviceType(raw: string, platform: string, model: string): DeviceType {
  const s = `${raw} ${model}`.toLowerCase();
  if (platform === 'ipados' || /tablet|ipad/.test(s)) return 'tablet';
  if (/desktop|mini|tower|all in one|aio/.test(s)) return 'desktop';
  if (/workstation/.test(s)) return 'workstation';
  return 'laptop';
}

/** Pull a version out of a combined OS string such as "Windows 11 Pro 24H2" or "macOS 15.2". */
export function extractVersion(osName: string): string {
  const win = /\b(\d{2}H\d)\b/i.exec(osName);
  if (win) return (win[1] ?? '').toUpperCase();
  const num = /\b(\d{1,2}(?:\.\d+){0,2})\b(?!.*\d)/.exec(osName.replace(/windows 1[01]/i, ''));
  return num?.[1] ?? '';
}

/* --------------------------------------- validation --------------------------------------- */

const HOSTNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;

/**
 * Turn mapped CSV rows into device records. Rows with errors are rejected with a reason per
 * field; warnings are kept. Unmapped optional fields are marked unknown so rules skip them.
 */
export function validateImport(
  rows: readonly (readonly string[])[],
  mapping: ColumnMapping,
  opts: { asOf: string },
): ImportResult {
  const issues: RowIssue[] = [];
  const devices: DeviceRecord[] = [];
  const seenHost = new Map<string, number>();
  const seenId = new Map<string, number>();

  rows.forEach((cells, idx) => {
    const line = idx + 2;
    const get = (key: ImportFieldKey): string | null => {
      const col = mapping[key];
      if (col === null) return null;
      return (cells[col] ?? '').trim();
    };
    const rowIssues: RowIssue[] = [];
    const err = (field: ImportFieldKey | 'row', message: string, value?: string) =>
      rowIssues.push({ line, field, severity: 'error', message, ...(value !== undefined ? { value } : {}) });
    const warn = (field: ImportFieldKey, message: string, value?: string) =>
      rowIssues.push({
        line,
        field,
        severity: 'warning',
        message,
        ...(value !== undefined ? { value } : {}),
      });
    const unknown = new Set<keyof DeviceRecord>();

    function field<T>(
      key: ImportFieldKey,
      parse: (raw: string) => Parsed<T>,
      fallback: T,
      unknownKey?: keyof DeviceRecord,
    ): T {
      const raw = get(key);
      if (raw === null) {
        if (unknownKey) unknown.add(unknownKey);
        return fallback;
      }
      const p = parse(raw);
      if (p.ok) return p.value;
      err(key, p.message, raw);
      return fallback;
    }

    const hostname = get('hostname') ?? '';
    if (!hostname) err('hostname', 'Hostname is empty');
    else if (!HOSTNAME_RE.test(hostname)) err('hostname', `"${hostname}" is not a valid hostname`, hostname);

    const osName = get('osName') ?? '';
    const platform = inferPlatform(osName);
    if (!osName) err('osName', 'OS name is empty');
    else if (!platform) err('osName', `Cannot tell the platform from "${osName}"`, osName);

    let osVersion = get('osVersion') ?? '';
    if (!osVersion) osVersion = extractVersion(osName);
    if (!osVersion && osName)
      warn('osVersion', 'No OS version, so the supported-OS rule will flag this device');

    const lastCheckIn = field('lastCheckIn', parseDate, opts.asOf);
    if (lastCheckIn > addDays(opts.asOf, 1))
      err('lastCheckIn', `Last check-in ${lastCheckIn} is after the export date`, lastCheckIn);

    const location = field('location', parseLocation, 'Asheville NC (HQ)' as Location);
    const department = field('department', parseDepartment, 'Clinical' as Department);
    const encryption = field('encryption', parseEncryption, 'off' as EncryptionState, 'encryption');
    const recoveryKeyEscrowed = field('recoveryKeyEscrowed', parseBool, false, 'recoveryKeyEscrowed');
    const lastPatchedAt = field('lastPatchedAt', parseDate, opts.asOf, 'lastPatchedAt');
    const missingCriticalPatches = field('missingCriticalPatches', parseCount, 0, 'missingCriticalPatches');
    const oldestRaw = get('oldestMissingPatchDays');
    let oldestMissingPatchDays: number | null = null;
    if (oldestRaw !== null && oldestRaw !== '') {
      const p = parseCount(oldestRaw);
      if (p.ok) oldestMissingPatchDays = p.value;
      else err('oldestMissingPatchDays', p.message, oldestRaw);
    }
    const mdmEnrolled = field('mdmEnrolled', parseBool, false, 'mdmEnrolled');
    // iPadOS has no EDR agent; exports write "N/A" there, which is not an error.
    const edr =
      platform === 'ipados' ? ('missing' as EdrState) : field('edr', parseEdr, 'missing' as EdrState, 'edr');
    const edrSignatureAgeDays = platform === 'ipados' ? 0 : field('edrSignatureAgeDays', parseCount, 0);
    const firewallRaw = get('firewallEnabled');
    let firewallEnabled: boolean | null = platform === 'ipados' ? null : false;
    if (firewallRaw === null) unknown.add('firewallEnabled');
    else if (platform !== 'ipados' && !['', 'n/a', 'na'].includes(firewallRaw.toLowerCase())) {
      const p = parseBool(firewallRaw);
      if (p.ok) firewallEnabled = p.value;
      else err('firewallEnabled', p.message, firewallRaw);
    }
    const screenLockMinutes = field('screenLockMinutes', parseLock, null, 'screenLockMinutes');
    const localAdminsRaw = get('localAdmins');
    if (localAdminsRaw === null) unknown.add('localAdmins');
    const localAdmins = parseAdmins(localAdminsRaw ?? '');
    const warrantyRaw = get('warrantyEnd');
    let warrantyEnd = addDays(opts.asOf, 365);
    if (warrantyRaw === null || warrantyRaw === '') unknown.add('warrantyEnd');
    else {
      const p = parseDate(warrantyRaw);
      if (p.ok) warrantyEnd = p.value;
      else err('warrantyEnd', p.message, warrantyRaw);
    }
    const enrolledRaw = get('enrolledAt');
    let enrolledAt = lastCheckIn;
    if (enrolledRaw) {
      const p = parseDate(enrolledRaw);
      if (p.ok) enrolledAt = p.value;
      else warn('enrolledAt', p.message, enrolledRaw);
    }

    const assignedUser = get('assignedUser') || null;
    const statusParsed = field('userStatus', parseUserStatus, null);
    const userStatus: UserStatus = !assignedUser ? 'unassigned' : (statusParsed ?? 'active');

    if (platform && osVersion && !findRelease(platform, osName, osVersion)) {
      warn(
        'osVersion',
        `${osName} ${osVersion} is not in the supported OS catalogue, so OS-01 will flag it`,
        osVersion,
      );
    }

    const serial = get('serial') || '';
    const id = (serial || hostname).toUpperCase();
    if (hostname) {
      const prev = seenHost.get(hostname.toLowerCase());
      if (prev !== undefined) err('hostname', `Duplicate hostname, already on line ${prev}`, hostname);
    }
    if (serial) {
      const prev = seenId.get(id);
      if (prev !== undefined) err('serial', `Duplicate serial number, already on line ${prev}`, serial);
    }

    issues.push(...rowIssues);
    if (rowIssues.some((i) => i.severity === 'error') || !platform) return;
    seenHost.set(hostname.toLowerCase(), line);
    seenId.set(id, line);

    const model = get('model') ?? '';
    const record: DeviceRecord = {
      id,
      hostname,
      serial: serial || id,
      model: model || 'Unknown model',
      deviceType: parseDeviceType(get('deviceType') ?? '', platform, model),
      assignedUser,
      userStatus,
      department,
      location,
      platform,
      osName,
      osVersion,
      osBuild: get('osBuild') ?? '',
      lastCheckIn,
      encryption,
      recoveryKeyEscrowed,
      lastPatchedAt,
      missingCriticalPatches,
      oldestMissingPatchDays,
      mdmEnrolled,
      edr,
      edrSignatureAgeDays,
      firewallEnabled,
      screenLockMinutes,
      localAdmins,
      warrantyEnd,
      enrolledAt,
    };
    if (unknown.size > 0) record.unknownFields = [...unknown];
    devices.push(record);
  });

  return { devices, issues, rowsRead: rows.length, rowsAccepted: devices.length };
}

/* ------------------------------------- sample export ------------------------------------- */

const SAMPLE_HEADERS = [
  'Device Name',
  'Serial Number',
  'Model',
  'Form Factor',
  'Primary User',
  'Employee Status',
  'Dept',
  'Site',
  'Operating System',
  'OS Version',
  'Build',
  'Last Contact',
  'BitLocker/FileVault Status',
  'Recovery Key Backed Up',
  'Last Update Installed',
  'Pending Critical Updates',
  'Oldest Pending Critical (days)',
  'Managed',
  'Defender Status',
  'Signature Age',
  'Firewall',
  'Auto-Lock',
  'Local Administrators',
  'Warranty Expires',
  'First Enrolled',
];

const usDate = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const ENC_LABEL: Record<EncryptionState, string> = {
  encrypted: 'Fully Encrypted',
  encrypting: 'Encryption In Progress',
  suspended: 'Protection Suspended',
  off: 'Not Encrypted',
  unsupported: 'Not Supported',
};
const EDR_LABEL: Record<EdrState, string> = {
  healthy: 'Active',
  outdated: 'Signatures Out of Date',
  disabled: 'Disabled',
  missing: 'Not Installed',
};
const DEPT_LABEL: Record<Department, string> = {
  Clinical: 'Clinical',
  'Front Desk': 'Patient Access',
  'Billing & Revenue Cycle': 'Revenue Cycle',
  'Care Coordination': 'Care Coordination',
  HR: 'Human Resources',
  Finance: 'Finance',
  IT: 'Information Technology',
  Leadership: 'Executive',
};

/**
 * A realistic "this week's export" in a different column layout from the app's own fields:
 * US dates, Yes/No flags, vendor wording, site codes. It reflects a week of progress on the
 * given fleet (some fixes, one regression, a new hire, a retired PC) and carries five
 * deliberately broken rows so the validator has something to catch.
 */
export function buildSampleExport(current: readonly DeviceRecord[], exportDate: string): string {
  const rng = createRng(4242);
  const devices = current.map((d) => ({ ...d, localAdmins: [...d.localAdmins] }));
  const fixEnc = devices
    .filter((d) => d.encryption === 'suspended' || d.encryption === 'encrypting')
    .slice(0, 2);
  for (const d of fixEnc) d.encryption = 'encrypted';
  const stuck = devices
    .filter(
      (d) =>
        d.missingCriticalPatches > 0 &&
        (d.oldestMissingPatchDays ?? 99) > 14 &&
        d.lastCheckIn >= addDays(exportDate, -7),
    )
    .slice(0, 4);
  for (const d of stuck) {
    d.lastPatchedAt = addDays(exportDate, -1);
    d.missingCriticalPatches = 0;
    d.oldestMissingPatchDays = null;
  }
  const fw = devices.find((d) => d.firewallEnabled === true && d.platform === 'windows');
  if (fw) fw.firewallEnabled = false;
  const retireIdx = devices.findIndex(
    (d) => d.osName.startsWith('Windows 10') && !d.hostname.includes('LAB'),
  );
  if (retireIdx >= 0) devices.splice(retireIdx, 1);

  const rows: (string | number)[][] = [SAMPLE_HEADERS];
  const toRow = (d: DeviceRecord): (string | number)[] => [
    d.hostname,
    d.serial,
    d.model,
    d.deviceType[0]?.toUpperCase() + d.deviceType.slice(1),
    d.assignedUser ?? '',
    d.userStatus === 'departed' ? 'Terminated' : d.userStatus === 'active' ? 'Active' : '',
    DEPT_LABEL[d.department],
    SITE_CODES[d.location],
    d.osName,
    d.osVersion,
    d.osBuild,
    usDate(d.lastCheckIn),
    ENC_LABEL[d.encryption],
    d.recoveryKeyEscrowed ? 'Yes' : 'No',
    usDate(d.lastPatchedAt),
    d.missingCriticalPatches,
    d.oldestMissingPatchDays ?? '',
    d.mdmEnrolled ? 'Yes' : 'No',
    d.platform === 'ipados' ? 'N/A' : EDR_LABEL[d.edr],
    d.platform === 'ipados' ? '' : d.edrSignatureAgeDays,
    d.firewallEnabled === null ? 'N/A' : d.firewallEnabled ? 'On' : 'Off',
    d.screenLockMinutes === null ? 'Never' : `${d.screenLockMinutes} min`,
    d.localAdmins.length ? d.localAdmins.join('; ') : 'None',
    usDate(d.warrantyEnd),
    usDate(d.enrolledAt),
  ];
  for (const d of devices) rows.push(toRow(d));

  // Two new hires this week.
  const newHire = (n: number, user: string, site: Location, dept: Department): DeviceRecord => {
    const sn = `HD${String(rng.int(10000000, 99999999))}`;
    return {
      id: sn,
      hostname: `CL-${SITE_CODES[site]}-LT${String(150 + n)}`,
      serial: sn,
      model: 'Halden Atlas 14 G5',
      deviceType: 'laptop',
      assignedUser: user,
      userStatus: 'active',
      department: dept,
      location: site,
      platform: 'windows',
      osName: 'Windows 11 Pro',
      osVersion: '25H2',
      osBuild: '26200.7462',
      lastCheckIn: exportDate,
      encryption: n === 1 ? 'encrypting' : 'encrypted',
      recoveryKeyEscrowed: true,
      lastPatchedAt: addDays(exportDate, -2),
      missingCriticalPatches: 0,
      oldestMissingPatchDays: null,
      mdmEnrolled: true,
      edr: 'healthy',
      edrSignatureAgeDays: 0,
      firewallEnabled: true,
      screenLockMinutes: 10,
      localAdmins: [],
      warrantyEnd: addDays(exportDate, 3 * 365),
      enrolledAt: addDays(exportDate, -2),
    };
  };
  rows.push(toRow(newHire(1, 'Ophelia Marchetti', 'Charlotte NC', 'Clinical')));
  rows.push(toRow(newHire(2, 'Desmond Achterberg', 'Remote (Revenue Cycle)', 'Billing & Revenue Cycle')));

  // Deliberately broken rows for the validator to catch.
  const template = devices.find((d) => d.platform === 'windows') ?? devices[0];
  if (template) {
    const broken = (patch: (r: (string | number)[]) => void) => {
      const r = toRow({ ...template, serial: `HDX${rng.int(1000000, 9999999)}` });
      patch(r);
      rows.push(r);
    };
    broken((r) => {
      r[0] = '';
    });
    broken((r) => {
      r[0] = 'CL-KNX-LT777';
      r[11] = '13/45/2026';
    });
    broken((r) => {
      r[0] = 'CL-RAL-LT001';
      r[7] = 'Raleigh NC';
    });
    broken((r) => {
      r[0] = devices[4]?.hostname ?? 'CL-AVL-LT001';
    });
    broken((r) => {
      r[0] = 'CL-GSP-LT888';
      r[12] = 'Maybe';
    });
  }
  return toCsv(rows);
}
