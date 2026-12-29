import type { DeviceRecord } from './types';

/** A fully compliant Windows 11 laptop on 2026-12-30. Override fields per test. */
export function makeDevice(over: Partial<DeviceRecord> = {}): DeviceRecord {
  return {
    id: 'HDTEST0001',
    hostname: 'CL-AVL-LT001',
    serial: 'HDTEST0001',
    model: 'Halden Atlas 14 G5',
    deviceType: 'laptop',
    assignedUser: 'Ada Example',
    userStatus: 'active',
    department: 'Clinical',
    location: 'Asheville NC (HQ)',
    platform: 'windows',
    osName: 'Windows 11 Pro',
    osVersion: '25H2',
    osBuild: '26200.7000',
    lastCheckIn: '2026-12-29',
    encryption: 'encrypted',
    recoveryKeyEscrowed: true,
    lastPatchedAt: '2026-12-20',
    missingCriticalPatches: 0,
    oldestMissingPatchDays: null,
    mdmEnrolled: true,
    edr: 'healthy',
    edrSignatureAgeDays: 0,
    firewallEnabled: true,
    screenLockMinutes: 10,
    localAdmins: [],
    warrantyEnd: '2028-06-01',
    enrolledAt: '2025-06-01',
    ...over,
  };
}

export const AS_OF = '2026-12-30';
