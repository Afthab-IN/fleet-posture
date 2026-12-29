import type { Platform } from './types';

/**
 * Supported operating system catalogue.
 *
 * Windows dates are Microsoft's published end-of-servicing dates for Home and Pro editions.
 * Apple does not publish end-of-life dates, so macOS and iPadOS follow Cedarline's policy:
 * the current major release and the two before it are supported (N-2). The date listed is the
 * day a release drops out of that window.
 */
export interface OsRelease {
  platform: Platform;
  /** Normalised family, e.g. "windows 11", "macos", "ubuntu". */
  family: string;
  version: string;
  label: string;
  endOfSupport: string;
  note: string;
}

export const OS_CATALOGUE: readonly OsRelease[] = [
  {
    platform: 'windows',
    family: 'windows 11',
    version: '25H2',
    label: 'Windows 11 25H2',
    endOfSupport: '2027-10-12',
    note: 'Current feature update',
  },
  {
    platform: 'windows',
    family: 'windows 11',
    version: '24H2',
    label: 'Windows 11 24H2',
    endOfSupport: '2026-10-13',
    note: 'Home and Pro servicing ended Oct 13, 2026',
  },
  {
    platform: 'windows',
    family: 'windows 11',
    version: '23H2',
    label: 'Windows 11 23H2',
    endOfSupport: '2025-11-11',
    note: 'Home and Pro servicing ended Nov 11, 2025',
  },
  {
    platform: 'windows',
    family: 'windows 11',
    version: '22H2',
    label: 'Windows 11 22H2',
    endOfSupport: '2024-10-08',
    note: 'Home and Pro servicing ended Oct 8, 2024',
  },
  {
    platform: 'windows',
    family: 'windows 10',
    version: '22H2',
    label: 'Windows 10 22H2',
    endOfSupport: '2025-10-14',
    note: 'Windows 10 reached end of support Oct 14, 2025',
  },
  {
    platform: 'windows',
    family: 'windows 10',
    version: '21H2',
    label: 'Windows 10 21H2',
    endOfSupport: '2023-06-13',
    note: 'Servicing ended Jun 13, 2023',
  },
  {
    platform: 'macos',
    family: 'macos',
    version: '27',
    label: 'macOS 27',
    endOfSupport: '2029-09-17',
    note: 'Current major release',
  },
  {
    platform: 'macos',
    family: 'macos',
    version: '26',
    label: 'macOS 26 Tahoe',
    endOfSupport: '2028-09-18',
    note: 'N-1',
  },
  {
    platform: 'macos',
    family: 'macos',
    version: '15',
    label: 'macOS 15 Sequoia',
    endOfSupport: '2027-09-13',
    note: 'N-2, leaves policy window Sep 2027',
  },
  {
    platform: 'macos',
    family: 'macos',
    version: '14',
    label: 'macOS 14 Sonoma',
    endOfSupport: '2026-09-14',
    note: 'Fell out of the N-2 window Sep 2026',
  },
  {
    platform: 'macos',
    family: 'macos',
    version: '13',
    label: 'macOS 13 Ventura',
    endOfSupport: '2025-09-15',
    note: 'Fell out of the N-2 window Sep 2025',
  },
  {
    platform: 'ipados',
    family: 'ipados',
    version: '27',
    label: 'iPadOS 27',
    endOfSupport: '2029-09-17',
    note: 'Current major release',
  },
  {
    platform: 'ipados',
    family: 'ipados',
    version: '26',
    label: 'iPadOS 26',
    endOfSupport: '2028-09-18',
    note: 'N-1',
  },
  {
    platform: 'ipados',
    family: 'ipados',
    version: '18',
    label: 'iPadOS 18',
    endOfSupport: '2027-09-13',
    note: 'N-2',
  },
  {
    platform: 'ipados',
    family: 'ipados',
    version: '17',
    label: 'iPadOS 17',
    endOfSupport: '2026-09-14',
    note: 'Fell out of the N-2 window Sep 2026',
  },
  {
    platform: 'linux',
    family: 'ubuntu',
    version: '24.04',
    label: 'Ubuntu 24.04 LTS',
    endOfSupport: '2029-05-31',
    note: 'Standard support to May 2029',
  },
  {
    platform: 'linux',
    family: 'ubuntu',
    version: '22.04',
    label: 'Ubuntu 22.04 LTS',
    endOfSupport: '2027-05-31',
    note: 'Standard support to May 2027',
  },
  {
    platform: 'linux',
    family: 'ubuntu',
    version: '20.04',
    label: 'Ubuntu 20.04 LTS',
    endOfSupport: '2025-05-31',
    note: 'Standard support ended May 2025',
  },
];

/** Infer the platform from a free-text OS name, as found in MDM exports. */
export function inferPlatform(osName: string): Platform | null {
  const s = osName.toLowerCase();
  if (/ipados|ipad|\bios\b/.test(s)) return 'ipados';
  if (/mac\s?os|os x|darwin/.test(s)) return 'macos';
  if (/windows|win1[01]\b/.test(s)) return 'windows';
  if (/ubuntu|linux|debian|fedora|rhel|red hat|rocky|alma/.test(s)) return 'linux';
  return null;
}

function familyOf(osName: string, platform: Platform): string {
  const s = osName.toLowerCase();
  if (platform === 'windows') {
    if (/windows\s?11|win11/.test(s)) return 'windows 11';
    if (/windows\s?10|win10/.test(s)) return 'windows 10';
    return 'windows ?';
  }
  if (platform === 'linux') return s.includes('ubuntu') ? 'ubuntu' : 'linux ?';
  return platform;
}

/** Normalise "15.2.1" to "15", "24.04.1 LTS" to "24.04", "23h2" to "23H2". */
function normaliseVersion(version: string, platform: Platform): string {
  const v = version.trim();
  if (platform === 'windows') return v.toUpperCase();
  if (platform === 'linux') {
    const m = /(\d{2}\.\d{2})/.exec(v);
    return m?.[1] ?? v;
  }
  const m = /^(\d+)/.exec(v);
  return m?.[1] ?? v;
}

export function findRelease(platform: Platform, osName: string, osVersion: string): OsRelease | null {
  const family = familyOf(osName, platform);
  const version = normaliseVersion(osVersion, platform);
  return (
    OS_CATALOGUE.find((r) => r.platform === platform && r.family === family && r.version === version) ?? null
  );
}

export function isHomeEdition(osName: string): boolean {
  return /\bhome\b/i.test(osName);
}
