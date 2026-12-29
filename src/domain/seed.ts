import { addDays, daysBetween, maxDate, minDate, nthWeekdayOfMonth, toEpochDay } from './dates';
import { createRng, hashString, type Rng } from './prng';
import type {
  Department,
  DeviceRecord,
  DeviceType,
  Location,
  Platform,
  PolicyException,
  Snapshot,
  Ticket,
} from './types';

/**
 * Deterministic fleet generator for the fictional Cedarline Health.
 *
 * The fleet is modelled as "current state plus history": every device has its present values, a
 * patch behaviour, an optional date it went quiet, and a list of field changes with the week they
 * happened. Each weekly snapshot is derived from that model, so the 12-week trend, the drift
 * view and each device's history all agree with the current state by construction.
 */

export const SEED = 20261230;
export const WEEKS = 12;

export interface FieldEvent {
  /** Snapshot index (1..WEEKS-1) where the current value first appears. */
  week: number;
  /** Values the device had before this change. */
  before: Partial<DeviceRecord>;
}

export type PatchKind = 'prompt' | 'slow' | 'stuck';

export interface PatchProfile {
  kind: PatchKind;
  /** Days between a release and its install. */
  lag: number;
  /** Stuck devices stop installing from this date... */
  stuckFrom?: string;
  /** ...until IT fixes them on this date (catch-up install). */
  resumedAt?: string;
}

export interface SeedDevice {
  base: DeviceRecord;
  patch: PatchProfile;
  /** The agent stopped reporting on this date. */
  offlineSince?: string;
  events: FieldEvent[];
  /** Present in snapshots up to and including this index, then retired. */
  retiredAfter?: number;
}

export interface Release {
  date: string;
  critical: number;
}

/** Vendor update calendar used to derive patch age and missing critical patches. */
export function releasesBetween(platform: Platform, from: string, to: string): Release[] {
  const out: Release[] = [];
  if (platform === 'linux') {
    // Weekly security notices on Thursdays, occasionally rated critical.
    let d = from;
    while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 4) d = addDays(d, 1);
    for (; d <= to; d = addDays(d, 7))
      out.push({ date: d, critical: hashString(`lnx${d}`) % 5 === 0 ? 1 : 0 });
    return out;
  }
  const start = new Date(`${from}T00:00:00Z`);
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  for (;;) {
    const monthKey = `${y}-${m}`;
    const dates: Release[] =
      platform === 'windows'
        ? [
            // Patch Tuesday (security) and the optional fourth-week preview.
            { date: nthWeekdayOfMonth(y, m, 2, 2), critical: 1 + (hashString(`win${monthKey}`) % 3) },
            { date: nthWeekdayOfMonth(y, m, 2, 4), critical: 0 },
          ]
        : [
            { date: nthWeekdayOfMonth(y, m, 1, 1), critical: 0 },
            { date: nthWeekdayOfMonth(y, m, 1, 3), critical: 1 + (hashString(`apl${monthKey}`) % 2) },
          ];
    for (const r of dates) if (r.date >= from && r.date <= to) out.push(r);
    if (dates.every((r) => r.date > to)) break;
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** When (if ever) a device installs a given release under its patch profile. */
export function installDate(release: Release, profile: PatchProfile): string | null {
  const planned = addDays(release.date, profile.lag);
  if (profile.kind !== 'stuck' || !profile.stuckFrom || planned < profile.stuckFrom) return planned;
  if (profile.resumedAt) return maxDate(planned, profile.resumedAt);
  return null;
}

/** The device's patch facts as the MDM would see them on date `at`, given its last check-in. */
export function patchStateAt(
  platform: Platform,
  profile: PatchProfile,
  at: string,
  lastCheckIn: string,
  enrolledAt: string,
): { lastPatchedAt: string; missingCriticalPatches: number; oldestMissingPatchDays: number | null } {
  const horizon = addDays(at, -240);
  const releases = releasesBetween(platform, horizon, at);
  const visibleUntil = minDate(at, lastCheckIn);
  let lastPatchedAt = minDate(enrolledAt, visibleUntil);
  for (const r of releases) {
    const inst = installDate(r, profile);
    if (inst && inst <= visibleUntil && inst > lastPatchedAt) lastPatchedAt = inst;
  }
  // The agent reports what it saw at its last check-in: releases out by then but not installed.
  let missing = 0;
  let oldest: string | null = null;
  for (const r of releases) {
    if (r.date > visibleUntil || r.critical === 0 || r.date < enrolledAt) continue;
    const inst = installDate(r, profile);
    if (!inst || inst > visibleUntil) {
      missing += r.critical;
      if (!oldest || r.date < oldest) oldest = r.date;
    }
  }
  return {
    lastPatchedAt,
    missingCriticalPatches: missing,
    oldestMissingPatchDays: oldest ? daysBetween(oldest, at) : null,
  };
}

export function snapshotDates(asOf: string, weeks = WEEKS): string[] {
  return Array.from({ length: weeks }, (_, i) => addDays(asOf, -7 * (weeks - 1 - i)));
}

/** Materialise one seeded device on snapshot `index` (date `at`). Null when not in inventory then. */
export function recordAt(sd: SeedDevice, index: number, at: string): DeviceRecord | null {
  if (sd.base.enrolledAt > at) return null;
  if (sd.retiredAfter !== undefined && index > sd.retiredAfter) return null;
  const rec: DeviceRecord = { ...sd.base, localAdmins: [...sd.base.localAdmins] };
  const later = sd.events.filter((e) => e.week > index).sort((a, b) => b.week - a.week);
  for (const e of later) Object.assign(rec, e.before);
  const offset = hashString(rec.id) % 2;
  rec.lastCheckIn =
    sd.offlineSince && sd.offlineSince <= at
      ? sd.offlineSince
      : maxDate(addDays(at, -offset), rec.enrolledAt);
  const p = patchStateAt(rec.platform, sd.patch, at, rec.lastCheckIn, rec.enrolledAt);
  rec.lastPatchedAt = p.lastPatchedAt;
  rec.missingCriticalPatches = p.missingCriticalPatches;
  rec.oldestMissingPatchDays = p.oldestMissingPatchDays;
  return rec;
}

export function buildSnapshots(seedDevices: readonly SeedDevice[], asOf: string): Snapshot[] {
  return snapshotDates(asOf).map((at, i) => ({
    id: `seed-w${String(i + 1).padStart(2, '0')}`,
    takenAt: at,
    label: i === WEEKS - 1 ? 'Current (weekly MDM sync)' : `Weekly MDM sync ${i + 1}`,
    source: 'seed' as const,
    devices: seedDevices.map((sd) => recordAt(sd, i, at)).filter((d): d is DeviceRecord => d !== null),
  }));
}

/* ------------------------------------------------------------------------------------------- */
/* Fleet composition                                                                             */
/* ------------------------------------------------------------------------------------------- */

const FIRST = [
  'Aaliyah',
  'Abdul',
  'Adaeze',
  'Aiko',
  'Alejandro',
  'Amara',
  'Andre',
  'Anika',
  'Arjun',
  'Beatriz',
  'Bilal',
  'Brooke',
  'Camila',
  'Carmen',
  'Chen',
  'Chidi',
  'Claire',
  'Darius',
  'Deepa',
  'Diego',
  'Elena',
  'Emeka',
  'Esther',
  'Farah',
  'Felipe',
  'Gabriela',
  'Grace',
  'Hana',
  'Hector',
  'Imani',
  'Ines',
  'Isaac',
  'Jada',
  'Jamal',
  'Javier',
  'Jin',
  'Jordan',
  'Kai',
  'Kareem',
  'Keisha',
  'Kenji',
  'Laila',
  'Leah',
  'Liam',
  'Lucia',
  'Malik',
  'Maren',
  'Mateo',
  'Maya',
  'Mei',
  'Miguel',
  'Nadia',
  'Naomi',
  'Nikhil',
  'Noah',
  'Olivia',
  'Omar',
  'Paloma',
  'Quinn',
  'Rafael',
  'Rania',
  'Rhea',
  'Rosa',
  'Ruth',
  'Samir',
  'Sara',
  'Sean',
  'Simone',
  'Sofia',
  'Tariq',
  'Tessa',
  'Theo',
  'Valeria',
  'Victor',
  'Wen',
  'Xavier',
  'Yara',
  'Yusuf',
  'Zainab',
  'Zoe',
  'Hollis',
  'Wendell',
  'Annette',
  'Curtis',
];
const LAST = [
  'Abbott',
  'Adeyemi',
  'Alvarez',
  'Banerjee',
  'Barrett',
  'Bello',
  'Brennan',
  'Castillo',
  'Chandra',
  'Choi',
  'Coleman',
  'Delgado',
  'Dlamini',
  'Duarte',
  'Ellison',
  'Espinoza',
  'Fairbanks',
  'Farouk',
  'Fischer',
  'Garrison',
  'Gutierrez',
  'Haddad',
  'Hargrove',
  'Holloway',
  'Ibarra',
  'Iwasaki',
  'Jansen',
  'Kapoor',
  'Kowalski',
  'Lambert',
  'Lindqvist',
  'Mahmoud',
  'Marsh',
  'McAllister',
  'Mensah',
  'Moreau',
  'Nakamura',
  'Nguyen',
  'Novak',
  'Okafor',
  'Olsen',
  'Ortega',
  'Pacheco',
  'Patel',
  'Pruitt',
  'Quintero',
  'Rahman',
  'Reyes',
  'Rosen',
  'Saldana',
  'Sato',
  'Schreiber',
  'Shah',
  'Sokolov',
  'Stroud',
  'Suarez',
  'Tanaka',
  'Thibodeaux',
  'Underwood',
  'Valdez',
  'Vance',
  'Wainwright',
  'Whitaker',
  'Yamamoto',
  'Yilmaz',
  'Zamora',
  'Ziegler',
  'Boateng',
  'Calderon',
  'Faulkner',
  'Greer',
  'Lowery',
  'Pickett',
];

export const IT_TEAM = [
  { name: 'Dana Whitfield', title: 'IT Manager' },
  { name: 'Marcus Oyelaran', title: 'Systems Administrator' },
  { name: 'Lena Park', title: 'Desktop Support Technician' },
] as const;

export const SITE_CODES: Record<Location, string> = {
  'Asheville NC (HQ)': 'AVL',
  'Charlotte NC': 'CLT',
  'Durham NC': 'DUR',
  'Greenville SC': 'GSP',
  'Knoxville TN': 'KNX',
  'Roanoke VA': 'ROA',
  'Chattanooga TN': 'CHA',
  'Spartanburg SC': 'SPA',
  'Boone NC': 'BOO',
  'Remote (Revenue Cycle)': 'REM',
};

const CLINICS: Location[] = [
  'Charlotte NC',
  'Durham NC',
  'Greenville SC',
  'Knoxville TN',
  'Roanoke VA',
  'Chattanooga TN',
  'Spartanburg SC',
  'Boone NC',
];

interface Person {
  name: string;
  department: Department;
  location: Location;
}

function buildStaff(rng: Rng): Person[] {
  const used = new Set<string>(IT_TEAM.map((p) => p.name));
  used.add('Renee Calloway');
  used.add('Thomas Achebe');
  const name = (): string => {
    for (;;) {
      const n = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
      if (!used.has(n)) {
        used.add(n);
        return n;
      }
    }
  };
  const staff: Person[] = [];
  const add = (count: number, department: Department, location: Location) => {
    for (let i = 0; i < count; i++) staff.push({ name: name(), department, location });
  };
  const hq: Location = 'Asheville NC (HQ)';
  staff.push({ name: 'Thomas Achebe', department: 'Leadership', location: hq });
  staff.push({ name: 'Renee Calloway', department: 'Leadership', location: hq });
  add(4, 'Leadership', hq);
  for (const p of IT_TEAM) staff.push({ name: p.name, department: 'IT', location: hq });
  add(4, 'HR', hq);
  add(5, 'Finance', hq);
  add(8, 'Billing & Revenue Cycle', hq);
  add(14, 'Clinical', hq);
  add(4, 'Front Desk', hq);
  add(3, 'Care Coordination', hq);
  add(12, 'Billing & Revenue Cycle', 'Remote (Revenue Cycle)');
  CLINICS.forEach((loc, i) => {
    add(i === 7 ? 7 : 8, 'Clinical', loc);
    add(3, 'Front Desk', loc);
    add(2, 'Care Coordination', loc);
  });
  return staff;
}

const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
function serial(rng: Rng, prefix: string, len: number): string {
  let s = prefix;
  while (s.length < len) s += ALNUM[rng.int(0, ALNUM.length - 1)];
  return s;
}

type OsChoice = Pick<DeviceRecord, 'osName' | 'osVersion' | 'osBuild'>;

const WIN_BUILD: Record<string, string> = {
  '25H2': '26200',
  '24H2': '26100',
  '23H2': '22631',
  '22H2': '19045',
  '21H2': '19044',
};
function winOs(rng: Rng, family: '11' | '10', edition: 'Pro' | 'Home', version: string): OsChoice {
  return {
    osName: `Windows ${family} ${edition}`,
    osVersion: version,
    osBuild: `${WIN_BUILD[version] ?? '0'}.${rng.int(4000, 7600)}`,
  };
}
const MAC_NAMES: Record<string, string> = {
  '27': 'macOS 27',
  '26': 'macOS 26 Tahoe',
  '15': 'macOS 15 Sequoia',
  '14': 'macOS 14 Sonoma',
};
const MAC_BUILD: Record<string, string> = { '27': '26C', '26': '25F', '15': '24G', '14': '23H' };
function macOs(rng: Rng, major: string): OsChoice {
  const minor = major === '27' ? rng.int(1, 2) : major === '26' ? rng.int(5, 7) : rng.int(6, 7);
  return {
    osName: MAC_NAMES[major] ?? `macOS ${major}`,
    osVersion: `${major}.${minor}`,
    osBuild: `${MAC_BUILD[major] ?? '0'}${rng.int(30, 99)}`,
  };
}
function ipadOs(rng: Rng, major: string): OsChoice {
  return {
    osName: `iPadOS ${major}`,
    osVersion: `${major}.${rng.int(1, 3)}`,
    osBuild: `${Number(major) - 1}D${rng.int(40, 90)}`,
  };
}

interface Blueprint {
  platform: Platform;
  deviceType: DeviceType;
  model: string;
  typeCode: string;
}

function blueprintFor(rng: Rng, dept: Department): Blueprint {
  const winLaptop: Blueprint = {
    platform: 'windows',
    deviceType: 'laptop',
    model: 'Halden Atlas 14 G5',
    typeCode: 'LT',
  };
  const winDesk: Blueprint = {
    platform: 'windows',
    deviceType: 'desktop',
    model: 'Halden Mini D7',
    typeCode: 'DT',
  };
  const mac: Blueprint = {
    platform: 'macos',
    deviceType: 'laptop',
    model: rng.pick(['MacBook Air 13" M3', 'MacBook Pro 14" M4', 'MacBook Air 13" M2']),
    typeCode: 'MB',
  };
  switch (dept) {
    case 'Leadership':
      return mac;
    case 'HR':
    case 'Finance':
      return rng.chance(0.4) ? mac : winLaptop;
    case 'Clinical':
      return rng.chance(0.25) ? mac : winLaptop;
    case 'Care Coordination':
      return rng.chance(0.2) ? mac : winLaptop;
    case 'Front Desk':
      return winDesk;
    case 'Billing & Revenue Cycle':
      return rng.chance(0.3) ? winDesk : winLaptop;
    case 'IT':
      return mac;
  }
}

function emptyDevice(): Omit<
  DeviceRecord,
  | 'id'
  | 'hostname'
  | 'serial'
  | 'model'
  | 'deviceType'
  | 'assignedUser'
  | 'department'
  | 'location'
  | 'platform'
  | 'osName'
  | 'osVersion'
  | 'osBuild'
  | 'enrolledAt'
  | 'warrantyEnd'
> {
  return {
    userStatus: 'active',
    lastCheckIn: '',
    encryption: 'encrypted',
    recoveryKeyEscrowed: true,
    lastPatchedAt: '',
    missingCriticalPatches: 0,
    oldestMissingPatchDays: null,
    mdmEnrolled: true,
    edr: 'healthy',
    edrSignatureAgeDays: 0,
    firewallEnabled: true,
    screenLockMinutes: 10,
    localAdmins: [],
  };
}

export interface SeedResult {
  asOf: string;
  snapshots: Snapshot[];
  seedDevices: SeedDevice[];
  exceptions: PolicyException[];
  tickets: Ticket[];
}

export function generateSeed(asOf: string, seed = SEED): SeedResult {
  const rng = createRng(seed);
  const staff = buildStaff(rng);
  const devices: SeedDevice[] = [];
  const counters = new Map<string, number>();
  const hostFor = (loc: Location, code: string) => {
    const key = `${SITE_CODES[loc]}-${code}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return `CL-${key}${String(n).padStart(3, '0')}`;
  };
  const windowStart = addDays(asOf, -7 * (WEEKS - 1));

  const make = (
    bp: Blueprint,
    os: OsChoice,
    owner: { name: string | null; department: Department; location: Location },
    ageDays: number,
  ): SeedDevice => {
    const enrolledAt = addDays(asOf, -ageDays);
    const prefix =
      bp.platform === 'windows' || bp.platform === 'linux' ? 'HD' : bp.platform === 'macos' ? 'C0' : 'DM';
    const sn = serial(rng, prefix, bp.platform === 'windows' || bp.platform === 'linux' ? 10 : 12);
    const base: DeviceRecord = {
      ...emptyDevice(),
      id: sn,
      serial: sn,
      hostname: hostFor(owner.location, bp.typeCode),
      model: bp.model,
      deviceType: bp.deviceType,
      assignedUser: owner.name,
      userStatus: owner.name ? 'active' : 'unassigned',
      department: owner.department,
      location: owner.location,
      platform: bp.platform,
      ...os,
      enrolledAt,
      warrantyEnd: addDays(enrolledAt, 3 * 365 + rng.int(-10, 10)),
      firewallEnabled: bp.platform === 'ipados' ? null : true,
      screenLockMinutes: bp.platform === 'ipados' ? 2 : rng.pick([5, 10, 10, 15]),
      edrSignatureAgeDays: bp.platform === 'ipados' ? 0 : rng.int(0, 1),
      recoveryKeyEscrowed: bp.platform === 'windows' || bp.platform === 'macos',
    };
    const kind: PatchKind = rng.weighted([
      ['prompt', 78],
      ['slow', 22],
    ]);
    const sd: SeedDevice = {
      base,
      patch: { kind, lag: kind === 'prompt' ? rng.int(1, 6) : rng.int(8, 17) },
      events: [],
    };
    devices.push(sd);
    return sd;
  };

  // Staff devices.
  for (const person of staff) {
    if (person.name === 'Marcus Oyelaran') {
      make(
        { platform: 'linux', deviceType: 'workstation', model: 'Corvan Workstation W5', typeCode: 'WS' },
        { osName: 'Ubuntu 24.04 LTS', osVersion: '24.04.3', osBuild: '6.8.0-90-generic' },
        person,
        rng.int(200, 700),
      );
      continue;
    }
    const bp = blueprintFor(rng, person.department);
    const os: OsChoice =
      bp.platform === 'macos'
        ? macOs(
            rng,
            rng.weighted([
              ['27', 52],
              ['26', 38],
              ['15', 10],
            ]),
          )
        : winOs(rng, '11', 'Pro', '25H2');
    if (bp.platform === 'windows' && rng.chance(0.25))
      bp.model = bp.deviceType === 'desktop' ? 'Halden Mini D5' : 'Halden Atlas 14 G4';
    make(bp, os, person, rng.int(120, 1000));
  }
  // Shared intake iPads, two per clinic and HQ.
  for (const loc of [...CLINICS, 'Asheville NC (HQ)' as Location]) {
    for (let i = 0; i < 2; i++) {
      make(
        {
          platform: 'ipados',
          deviceType: 'tablet',
          model: rng.pick(['iPad (10th gen)', 'iPad Air 11" M2']),
          typeCode: 'TB',
        },
        ipadOs(
          rng,
          rng.weighted([
            ['27', 60],
            ['26', 30],
            ['18', 10],
          ]),
        ),
        { name: `Shared: ${SITE_CODES[loc]} patient intake`, department: 'Front Desk', location: loc },
        rng.int(150, 900),
      );
    }
  }
  // IT bench workstations.
  for (let i = 0; i < 2; i++) {
    make(
      { platform: 'linux', deviceType: 'workstation', model: 'Corvan Workstation W5', typeCode: 'WS' },
      i === 0
        ? { osName: 'Ubuntu 24.04 LTS', osVersion: '24.04.3', osBuild: '6.8.0-90-generic' }
        : { osName: 'Ubuntu 22.04 LTS', osVersion: '22.04.5', osBuild: '5.15.0-160-generic' },
      { name: 'Shared: IT bench', department: 'IT', location: 'Asheville NC (HQ)' },
      rng.int(300, 900),
    );
  }

  const all = () => devices.filter((d) => d.retiredAfter === undefined);
  const special = new Set<SeedDevice>();
  const pick = (n: number, filter: (d: SeedDevice) => boolean): SeedDevice[] => {
    const pool = rng.shuffle(all().filter((d) => !special.has(d) && filter(d)));
    const chosen = pool.slice(0, n);
    return chosen;
  };
  const isWin = (d: SeedDevice) => d.base.platform === 'windows';
  const isMac = (d: SeedDevice) => d.base.platform === 'macos';
  const isPersonal = (d: SeedDevice) => !!d.base.assignedUser && !d.base.assignedUser.startsWith('Shared');
  const week = (lo = 1, hi = WEEKS - 1) => rng.int(lo, hi);

  // --- Older Windows still in service: Windows 10 22H2 desktops at clinics, past support. ---
  for (const d of pick(
    11,
    (x) => isWin(x) && x.base.location !== 'Remote (Revenue Cycle)' && x.base.deviceType === 'desktop',
  )) {
    Object.assign(d.base, winOs(rng, '10', 'Pro', '22H2'), { model: 'Halden Mini D4' });
    d.base.enrolledAt = addDays(asOf, -rng.int(1300, 1900));
    d.base.warrantyEnd = addDays(d.base.enrolledAt, 3 * 365);
    special.add(d);
  }
  // --- Windows 11 24H2 laptops that missed the 25H2 feature update (support ended Oct 13, 2026). ---
  for (const d of pick(7, (x) => isWin(x) && x.base.osVersion === '25H2')) {
    Object.assign(d.base, winOs(rng, '11', 'Pro', '24H2'));
    special.add(d);
  }
  // --- Most other Windows 11 devices upgraded from 24H2 to 25H2 during the window. ---
  for (const d of pick(46, (x) => isWin(x) && x.base.osVersion === '25H2')) {
    d.events.push({
      week: week(1, 9),
      before: { osVersion: '24H2', osBuild: `26100.${rng.int(4000, 7000)}` },
    });
  }
  // --- Macs on Sonoma, outside the N-2 window. ---
  for (const d of pick(3, isMac)) {
    Object.assign(d.base, macOs(rng, '14'), { model: 'MacBook Air 13" M1' });
    d.base.enrolledAt = addDays(asOf, -rng.int(1200, 1500));
    d.base.warrantyEnd = addDays(d.base.enrolledAt, 3 * 365);
    special.add(d);
  }
  // --- Macs upgraded off Sonoma during the window. ---
  for (const d of pick(5, (x) => isMac(x) && x.base.osName.startsWith('macOS 2'))) {
    d.events.push({ week: week(), before: { ...macOs(rng, '14') } });
  }
  // --- iPads stuck on iPadOS 17. ---
  for (const d of pick(2, (x) => x.base.platform === 'ipados')) {
    Object.assign(d.base, ipadOs(rng, '17'));
    special.add(d);
  }

  // --- Windows Home laptops bought at retail: cannot join, no BitLocker policy, no MDM, no EDR. ---
  for (const d of pick(
    4,
    (x) =>
      isWin(x) &&
      (x.base.location === 'Boone NC' ||
        x.base.location === 'Spartanburg SC' ||
        x.base.location === 'Roanoke VA') &&
      x.base.department !== 'Front Desk',
  )) {
    Object.assign(d.base, winOs(rng, '11', 'Home', '25H2'), {
      hostname: `DESKTOP-${serial(rng, '', 7)}`,
      model: 'Retail laptop (unmanaged)',
      encryption: 'unsupported',
      recoveryKeyEscrowed: false,
      mdmEnrolled: false,
      edr: 'missing',
      edrSignatureAgeDays: 0,
      screenLockMinutes: null,
      localAdmins: [d.base.assignedUser?.split(' ')[0]?.toLowerCase() ?? 'user'],
    });
    d.patch = { kind: 'slow', lag: rng.int(14, 26) };
    if (rng.chance(0.5)) d.base.enrolledAt = addDays(asOf, -rng.int(20, 60));
    special.add(d);
  }

  // --- The lab analyzer PC: vendor-certified on Windows 10 only, BitLocker not allowed. ---
  const lab = pick(
    1,
    (x) => isWin(x) && x.base.location === 'Durham NC' && x.base.deviceType === 'desktop',
  )[0];
  if (lab) {
    Object.assign(lab.base, winOs(rng, '10', 'Pro', '22H2'), {
      hostname: 'CL-DUR-LAB001',
      model: 'Halden Mini D4 (analyzer PC)',
      assignedUser: 'Shared: DUR lab analyzer',
      encryption: 'off',
      recoveryKeyEscrowed: false,
      localAdmins: ['labvendor_svc'],
      screenLockMinutes: 30,
    });
    lab.base.enrolledAt = addDays(asOf, -1650);
    lab.base.warrantyEnd = addDays(asOf, 210);
    special.add(lab);
  }

  // --- Encryption problems. ---
  for (const d of pick(2, isWin)) {
    // BitLocker suspended for a BIOS update and never resumed: a classic.
    d.base.encryption = 'suspended';
    d.events.push({ week: week(5), before: { encryption: 'encrypted' } });
    special.add(d);
  }
  for (const d of pick(1, isMac)) {
    d.base.encryption = 'encrypting';
    special.add(d);
  }
  for (const d of pick(2, (x) => isWin(x) || isMac(x))) {
    d.base.encryption = 'off';
    d.base.recoveryKeyEscrowed = false;
    special.add(d);
  }
  for (const d of pick(6, (x) => isWin(x) || isMac(x))) {
    d.events.push({ week: week(), before: { encryption: 'off', recoveryKeyEscrowed: false } });
  }
  for (const d of pick(5, (x) => isWin(x) || isMac(x))) {
    d.base.recoveryKeyEscrowed = false;
    special.add(d);
  }
  for (const d of pick(8, (x) => isWin(x) || isMac(x))) {
    d.events.push({ week: week(), before: { recoveryKeyEscrowed: false } });
  }

  // --- MDM enrolment gaps. ---
  for (const d of pick(1, isMac)) {
    Object.assign(d.base, {
      hostname: `${(d.base.assignedUser ?? 'Staff').split(' ')[0]}s-MacBook-Air`,
      mdmEnrolled: false,
      edr: 'missing',
      localAdmins: [(d.base.assignedUser ?? 'staff').split(' ')[0]?.toLowerCase() ?? 'staff'],
    });
    special.add(d);
  }
  for (const d of pick(5, (x) => !special.has(x))) {
    d.events.push({ week: week(1, 8), before: { mdmEnrolled: false } });
  }

  // --- Endpoint protection. ---
  for (const d of pick(2, (x) => isWin(x) || isMac(x))) {
    d.base.edr = 'disabled';
    d.events.push({ week: week(6), before: { edr: 'healthy' } });
    special.add(d);
  }
  for (const d of pick(4, (x) => x.base.platform !== 'ipados')) {
    d.base.edr = 'outdated';
    d.base.edrSignatureAgeDays = rng.int(5, 19);
    special.add(d);
  }
  for (const d of pick(7, (x) => x.base.platform !== 'ipados')) {
    d.events.push({
      week: week(),
      before: { edr: rng.pick(['outdated', 'disabled'] as const), edrSignatureAgeDays: rng.int(6, 30) },
    });
  }

  // --- Firewall. ---
  for (const d of pick(5, (x) => x.base.platform !== 'ipados')) {
    d.base.firewallEnabled = false;
    if (rng.chance(0.5)) d.events.push({ week: week(4), before: { firewallEnabled: true } });
    special.add(d);
  }
  for (const d of pick(8, (x) => x.base.platform !== 'ipados')) {
    d.events.push({ week: week(), before: { firewallEnabled: false } });
  }

  // --- Screen lock. A lock-policy rollout in week 6 fixed a batch of front-desk PCs. ---
  for (const d of pick(3, (x) => x.base.platform !== 'ipados')) {
    d.base.screenLockMinutes = null;
    special.add(d);
  }
  for (const d of pick(5, (x) => x.base.platform !== 'ipados')) {
    d.base.screenLockMinutes = rng.pick([20, 30, 60]);
    special.add(d);
  }
  for (const d of pick(14, (x) => x.base.department === 'Front Desk' && isWin(x))) {
    d.events.push({ week: 6, before: { screenLockMinutes: rng.pick([30, 60, null]) } });
  }

  // --- Local admin accounts. ---
  const adminNames = ['clinicadmin', 'support', 'Administrator', 'tech01', 'ehr_installer', 'printer_svc'];
  for (const d of pick(8, (x) => x.base.platform !== 'ipados')) {
    const first = (d.base.assignedUser ?? 'user').split(' ')[0]?.toLowerCase() ?? 'user';
    d.base.localAdmins = rng.chance(0.5) ? [rng.pick(adminNames)] : [`${first}.admin`, rng.pick(adminNames)];
    if (rng.chance(0.4)) d.events.push({ week: week(3), before: { localAdmins: [] } });
    special.add(d);
  }
  for (const d of pick(12, (x) => x.base.platform !== 'ipados' && x.base.localAdmins.length === 0)) {
    d.events.push({ week: week(2, 7), before: { localAdmins: [rng.pick(adminNames)] } });
  }

  // --- Ownership: devices still assigned to people who left. ---
  const departedNames = [
    'Gretchen Halvorsen',
    'Rashad Ellington',
    'Corinne Delacroix',
    'Ivan Petrosyan',
    'Lorraine Mbeki',
    'Wesley Tran',
  ];
  const departed = pick(4, isPersonal);
  departed.forEach((d, i) => {
    d.base.assignedUser = departedNames[i] ?? 'Former employee';
    d.base.userStatus = 'departed';
    // Two of them left during the window: their devices were fine until offboarding was missed.
    if (i < 2) d.events.push({ week: week(3, 10), before: { userStatus: 'active' } });
    special.add(d);
  });
  for (const d of pick(3, isPersonal)) {
    d.events.push({
      week: week(2, 9),
      before: {
        assignedUser: departedNames[4 + (hashString(d.base.id) % 2)] ?? null,
        userStatus: 'departed',
      },
    });
  }
  for (const d of pick(2, (x) => isWin(x) && x.base.deviceType === 'laptop')) {
    Object.assign(d.base, { assignedUser: null, userStatus: 'unassigned' });
    special.add(d);
  }

  // --- Devices that went quiet (lost, in a drawer, or left with a former employee). ---
  const quiet = [
    ...departed.slice(2, 3),
    ...pick(4, (x) => x.base.platform !== 'linux' && x.base.deviceType !== 'desktop'),
  ];
  quiet.forEach((d, i) => {
    const days = i === 0 ? 64 : i === 1 ? 71 : rng.int(16, 40);
    d.offlineSince = addDays(asOf, -days);
    special.add(d);
  });

  // --- Patch behaviour: devices stuck behind a failing update, some fixed by IT. ---
  for (const d of pick(9, (x) => x.base.platform !== 'linux')) {
    d.patch = { kind: 'stuck', lag: rng.int(2, 8), stuckFrom: addDays(asOf, -rng.int(40, 110)) };
    special.add(d);
  }
  for (const d of pick(10, (x) => x.base.platform !== 'linux')) {
    const stuckFrom = addDays(windowStart, -rng.int(5, 40));
    d.patch = {
      kind: 'stuck',
      lag: rng.int(2, 6),
      stuckFrom,
      resumedAt: addDays(windowStart, rng.int(10, 60)),
    };
  }

  // --- Retired devices: old Windows 10 PCs replaced by new Windows 11 PCs during the window. ---
  const replacements = pick(
    8,
    (x) => isWin(x) && x.base.osVersion === '25H2' && x.events.every((e) => !e.before.osVersion),
  );
  replacements.forEach((d, i) => {
    const retireIndex = 2 + i; // retired after snapshot 2..9
    const newEnrol = addDays(windowStart, 7 * retireIndex + rng.int(1, 6));
    d.base.enrolledAt = newEnrol;
    d.base.warrantyEnd = addDays(newEnrol, 3 * 365);
    d.base.model = d.base.deviceType === 'desktop' ? 'Halden Mini D7' : 'Halden Atlas 14 G5';
    const oldSerial = serial(rng, 'HD', 10);
    const oldEnrol = addDays(asOf, -rng.int(1500, 1950));
    devices.push({
      base: {
        ...d.base,
        id: oldSerial,
        serial: oldSerial,
        hostname: `${d.base.hostname.replace(/\d{3}$/, '')}${String(900 + i).padStart(3, '0')}`,
        model: d.base.deviceType === 'desktop' ? 'Halden Mini D4' : 'Halden Atlas 14 G2',
        ...winOs(rng, '10', 'Pro', '22H2'),
        enrolledAt: oldEnrol,
        warrantyEnd: addDays(oldEnrol, 3 * 365),
        screenLockMinutes: rng.pick([15, 30, null]),
        localAdmins: rng.chance(0.5) ? ['support'] : [],
        recoveryKeyEscrowed: rng.chance(0.5),
      },
      patch: { kind: 'slow', lag: rng.int(12, 25) },
      events: [],
      retiredAfter:
        newEnrol < windowStart ? 0 : Math.min(WEEKS - 2, Math.ceil(daysBetween(windowStart, newEnrol) / 7)),
    });
    special.add(d);
  });
  // --- A few brand-new hires' devices that arrived in the last weeks. ---
  for (const d of pick(3, (x) => isMac(x) || isWin(x))) {
    d.base.enrolledAt = addDays(asOf, -rng.int(3, 30));
    d.base.warrantyEnd = addDays(d.base.enrolledAt, 3 * 365);
  }

  // Events must never reference weeks before the device existed; drop those that would.
  const dates = snapshotDates(asOf);
  for (const d of devices) {
    d.events = d.events.filter((e) => (dates[e.week - 1] ?? '') >= d.base.enrolledAt);
  }

  const snapshots = buildSnapshots(devices, asOf);
  const current = snapshots[snapshots.length - 1]?.devices ?? [];
  const exceptions = seedExceptions(current, asOf);
  const tickets = seedTickets(current, asOf);
  return { asOf, snapshots, seedDevices: devices, exceptions, tickets };
}

function seedExceptions(current: readonly DeviceRecord[], asOf: string): PolicyException[] {
  const out: PolicyException[] = [];
  let n = 1;
  const add = (d: DeviceRecord | undefined, e: Omit<PolicyException, 'id' | 'deviceId' | 'hostname'>) => {
    if (!d) return;
    out.push({ id: `EX-${String(n++).padStart(3, '0')}`, deviceId: d.id, hostname: d.hostname, ...e });
  };
  const lab = current.find((d) => d.hostname === 'CL-DUR-LAB001');
  add(lab, {
    ruleId: 'OS-01',
    reason:
      'Pinecrest Labs analyzer software is only certified on Windows 10. Vendor upgrade to a Windows 11 build is scheduled for Q1.',
    compensatingControl:
      'Isolated lab VLAN, no internet route, no PHI stored after results upload to ChartWell EHR.',
    requestedBy: 'Marcus Oyelaran',
    approver: 'Renee Calloway',
    createdAt: addDays(asOf, -40),
    expiresOn: addDays(asOf, 48),
  });
  add(lab, {
    ruleId: 'ENC-01',
    reason: 'Analyzer vendor support contract is void if BitLocker is enabled on the controller PC.',
    compensatingControl:
      'PC is bolted in the locked lab room, results purge nightly, port control blocks USB storage.',
    requestedBy: 'Marcus Oyelaran',
    approver: 'Renee Calloway',
    createdAt: addDays(asOf, -40),
    expiresOn: addDays(asOf, 48),
  });
  add(lab, {
    ruleId: 'ADM-01',
    reason: 'Vendor service account needs local admin to apply analyzer firmware and calibration files.',
    compensatingControl: 'Account is disabled between vendor visits; password rotated after each visit.',
    requestedBy: 'Lena Park',
    approver: 'Dana Whitfield',
    createdAt: addDays(asOf, -75),
    expiresOn: addDays(asOf, 9),
  });
  const old = current.filter((d) => d.osName.startsWith('Windows 10') && d.hostname !== 'CL-DUR-LAB001');
  add(old[0], {
    ruleId: 'HW-01',
    reason: 'Replacement is in the Q1 hardware refresh purchase order already approved by Finance.',
    compensatingControl: 'Spare desktop staged at the clinic for same-day swap if the unit fails.',
    requestedBy: 'Dana Whitfield',
    approver: 'Thomas Achebe',
    createdAt: addDays(asOf, -30),
    expiresOn: addDays(asOf, 95),
  });
  const linuxWs = current.find((d) => d.platform === 'linux' && d.osVersion.startsWith('22.04'));
  add(linuxWs, {
    ruleId: 'LCK-01',
    reason: 'Bench workstation runs long imaging jobs on the IT bench, which is badge-access only.',
    compensatingControl: 'Room is badge controlled and covered by camera; no EHR access from this host.',
    requestedBy: 'Marcus Oyelaran',
    approver: 'Dana Whitfield',
    createdAt: addDays(asOf, -120),
    expiresOn: addDays(asOf, -6),
  });
  const slow = current.find(
    (d) => d.platform === 'windows' && d.missingCriticalPatches > 0 && d.hostname !== 'CL-DUR-LAB001',
  );
  add(slow, {
    ruleId: 'PAT-02',
    reason: 'ChartWell EHR print driver broke after last cumulative update; vendor fix pending.',
    compensatingControl: 'Device restricted to EHR and print, internet access via proxy allowlist only.',
    requestedBy: 'Lena Park',
    approver: 'Renee Calloway',
    createdAt: addDays(asOf, -50),
    expiresOn: addDays(asOf, 30),
    revokedAt: addDays(asOf, -12),
  });
  return out;
}

function seedTickets(current: readonly DeviceRecord[], asOf: string): Ticket[] {
  const suspended = current.find((d) => d.encryption === 'suspended');
  const departed = current.find((d) => d.userStatus === 'departed');
  const out: Ticket[] = [];
  if (suspended) {
    out.push({
      id: 'FP-1001',
      createdAt: addDays(asOf, -3),
      deviceId: suspended.id,
      hostname: suspended.hostname,
      assignedUser: suspended.assignedUser,
      location: suspended.location,
      ruleIds: ['ENC-01'],
      title: `${suspended.hostname}: resume BitLocker protection`,
      description:
        'BitLocker was suspended for a firmware update and never resumed. Run manage-bde -protectors -enable C: and confirm with manage-bde -status C:.',
      priority: 'P1',
      assignee: 'Lena Park',
      status: 'in-progress',
      dueOn: addDays(asOf, -1),
    });
  }
  if (departed) {
    out.push({
      id: 'FP-1002',
      createdAt: addDays(asOf, -6),
      deviceId: departed.id,
      hostname: departed.hostname,
      assignedUser: departed.assignedUser,
      location: departed.location,
      ruleIds: ['OWN-01'],
      title: `${departed.hostname}: recover device from departed employee`,
      description:
        'Device is still assigned to a departed employee. Recover the hardware, wipe, and reassign in inventory.',
      priority: 'P2',
      assignee: 'Dana Whitfield',
      status: 'open',
      dueOn: addDays(asOf, 1),
    });
  }
  return out;
}

/** Days a seeded device has been offline on `asOf` (for tests and fixtures). */
export function offlineDays(sd: SeedDevice, asOf: string): number {
  return sd.offlineSince ? toEpochDay(asOf) - toEpochDay(sd.offlineSince) : 0;
}
