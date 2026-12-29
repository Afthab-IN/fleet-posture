import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';
import { AS_OF, makeDevice } from './fixtures';
import {
  buildSampleExport,
  extractVersion,
  missingRequired,
  parseAdmins,
  parseDate,
  parseEdr,
  parseEncryption,
  parseLocation,
  parseLock,
  suggestMapping,
  validateImport,
  type ColumnMapping,
} from './importer';
import { evaluateFleet } from './scoring';
import { generateSeed } from './seed';

describe('value parsers', () => {
  it('reads ISO, ISO datetime and US dates, and rejects impossible ones', () => {
    expect(parseDate('2026-12-28')).toEqual({ ok: true, value: '2026-12-28' });
    expect(parseDate('2026-12-28T14:03:00Z')).toEqual({ ok: true, value: '2026-12-28' });
    expect(parseDate('12/28/2026')).toEqual({ ok: true, value: '2026-12-28' });
    expect(parseDate('1/5/26')).toEqual({ ok: true, value: '2026-01-05' });
    expect(parseDate('13/45/2026').ok).toBe(false);
    expect(parseDate('2026-02-30').ok).toBe(false);
    expect(parseDate('yesterday').ok).toBe(false);
  });
  it('maps vendor wording for encryption and protection states', () => {
    expect(parseEncryption('Fully Encrypted')).toEqual({ ok: true, value: 'encrypted' });
    expect(parseEncryption('Not Encrypted')).toEqual({ ok: true, value: 'off' });
    expect(parseEncryption('Fully Decrypted')).toEqual({ ok: true, value: 'off' });
    expect(parseEncryption('Encryption In Progress')).toEqual({ ok: true, value: 'encrypting' });
    expect(parseEncryption('Protection Suspended')).toEqual({ ok: true, value: 'suspended' });
    expect(parseEncryption('Maybe').ok).toBe(false);
    expect(parseEdr('Signatures Out of Date')).toEqual({ ok: true, value: 'outdated' });
    expect(parseEdr('Not Installed')).toEqual({ ok: true, value: 'missing' });
    expect(parseEdr('Running')).toEqual({ ok: true, value: 'healthy' });
  });
  it('reads lock timeouts in minutes or seconds and "Never" as no lock', () => {
    expect(parseLock('15 min')).toEqual({ ok: true, value: 15 });
    expect(parseLock('900 seconds')).toEqual({ ok: true, value: 15 });
    expect(parseLock('Never')).toEqual({ ok: true, value: null });
    expect(parseLock('soon').ok).toBe(false);
  });
  it('reads admin lists and bare counts', () => {
    expect(parseAdmins('support; tech01')).toEqual(['support', 'tech01']);
    expect(parseAdmins('None')).toEqual([]);
    expect(parseAdmins('2')).toHaveLength(2);
  });
  it('normalises site codes and city names, and lists known sites on failure', () => {
    expect(parseLocation('AVL')).toEqual({ ok: true, value: 'Asheville NC (HQ)' });
    expect(parseLocation('knoxville')).toEqual({ ok: true, value: 'Knoxville TN' });
    const bad = parseLocation('Raleigh NC');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain('AVL');
  });
  it('extracts versions from combined OS strings', () => {
    expect(extractVersion('Windows 11 Pro 24H2')).toBe('24H2');
    expect(extractVersion('macOS 15.2')).toBe('15.2');
    expect(extractVersion('Windows 11 Pro')).toBe('');
  });
});

describe('column mapping', () => {
  it('suggests a mapping for an unfamiliar export layout', () => {
    const headers = [
      'Device Name',
      'Primary User',
      'Dept',
      'Site',
      'Operating System',
      'Last Contact',
      'BitLocker/FileVault Status',
      'Managed',
    ];
    const m = suggestMapping(headers);
    expect(m.hostname).toBe(0);
    expect(m.assignedUser).toBe(1);
    expect(m.department).toBe(2);
    expect(m.location).toBe(3);
    expect(m.osName).toBe(4);
    expect(m.lastCheckIn).toBe(5);
    expect(m.encryption).toBe(6);
    expect(m.mdmEnrolled).toBe(7);
    expect(missingRequired(m)).toEqual([]);
  });
  it('never maps one column to two fields', () => {
    const m = suggestMapping(['Name', 'OS', 'Site', 'Dept', 'Last Seen']);
    const used = Object.values(m).filter((v) => v !== null);
    expect(new Set(used).size).toBe(used.length);
  });
  it('reports unmapped required fields', () => {
    expect(missingRequired(suggestMapping(['Name', 'OS']))).toEqual([
      'department',
      'location',
      'lastCheckIn',
    ]);
  });
});

describe('validateImport', () => {
  const headers = ['Name', 'OS', 'OS Version', 'Site', 'Dept', 'Last Seen', 'Encryption'];
  const mapping = suggestMapping(headers);

  it('builds device records and marks unmapped fields as unknown', () => {
    const res = validateImport(
      [['CL-AVL-LT001', 'Windows 11 Pro', '25H2', 'AVL', 'Clinical', '12/29/2026', 'Fully Encrypted']],
      mapping,
      {
        asOf: AS_OF,
      },
    );
    expect(res.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(res.devices).toHaveLength(1);
    const d = res.devices[0];
    expect(d?.platform).toBe('windows');
    expect(d?.encryption).toBe('encrypted');
    expect(d?.unknownFields).toContain('firewallEnabled');
    expect(d?.unknownFields).not.toContain('encryption');
  });

  it('rejects rows with errors and reports the file line number', () => {
    const res = validateImport(
      [
        ['', 'Windows 11 Pro', '25H2', 'AVL', 'Clinical', '12/29/2026', 'On'],
        ['CL-1', 'BeOS', '5', 'AVL', 'Clinical', '12/29/2026', 'On'],
        ['CL-2', 'Windows 11 Pro', '25H2', 'Raleigh', 'Clinical', '12/29/2026', 'On'],
        ['CL-3', 'Windows 11 Pro', '25H2', 'AVL', 'Clinical', '01/09/2027', 'On'],
        ['CL-4', 'Windows 11 Pro', '25H2', 'AVL', 'Clinical', '12/29/2026', 'On'],
        ['cl-4', 'Windows 11 Pro', '25H2', 'AVL', 'Clinical', '12/29/2026', 'On'],
      ],
      mapping,
      { asOf: AS_OF },
    );
    expect(res.rowsAccepted).toBe(1);
    const errors = res.issues.filter((i) => i.severity === 'error');
    expect(errors.map((e) => [e.line, e.field])).toEqual([
      [2, 'hostname'],
      [3, 'osName'],
      [4, 'location'],
      [5, 'lastCheckIn'],
      [7, 'hostname'],
    ]);
    expect(errors[4]?.message).toContain('line 6');
  });

  it('warns about OS versions it cannot vouch for without rejecting the row', () => {
    const res = validateImport(
      [['CL-9', 'Windows 11 Pro', '21H2', 'AVL', 'IT', '12/29/2026', 'On']],
      mapping,
      { asOf: AS_OF },
    );
    expect(res.rowsAccepted).toBe(1);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0]?.severity).toBe('warning');
  });
});

describe('sample MDM export', () => {
  const seed = generateSeed(AS_OF);
  const current = seed.snapshots[seed.snapshots.length - 1]?.devices ?? [];
  const csv = buildSampleExport(current, AS_OF);
  const [header = [], ...rows] = parseCsv(csv);
  const mapping = suggestMapping(header) as ColumnMapping;

  it('uses headers that differ from the app field names but auto-map completely', () => {
    expect(header).toContain('Device Name');
    expect(header).not.toContain('hostname');
    expect(missingRequired(mapping)).toEqual([]);
    const unmapped = Object.entries(mapping).filter(([, v]) => v === null);
    expect(unmapped.map(([k]) => k)).toEqual([]);
  });

  it('imports every good row and catches exactly the five planted errors', () => {
    const res = validateImport(rows, mapping, { asOf: AS_OF });
    const errorLines = new Set(res.issues.filter((i) => i.severity === 'error').map((i) => i.line));
    expect(errorLines.size).toBe(5);
    // One retired, two new hires, five broken rows.
    expect(res.rowsAccepted).toBe(current.length - 1 + 2);
  });

  it('round-trips unchanged devices to the same posture score', () => {
    const res = validateImport(rows, mapping, { asOf: AS_OF });
    const before = evaluateFleet(current, [], [], { asOf: AS_OF });
    const after = evaluateFleet(res.devices, [], [], { asOf: AS_OF });
    let compared = 0;
    for (const e of after.devices) {
      const orig = before.byId.get(e.device.id);
      if (!orig) continue;
      const sameFacts =
        orig.device.encryption === e.device.encryption &&
        orig.device.missingCriticalPatches === e.device.missingCriticalPatches &&
        orig.device.firewallEnabled === e.device.firewallEnabled;
      if (!sameFacts) continue;
      compared += 1;
      expect(e.score, e.device.hostname).toBe(orig.score);
    }
    expect(compared).toBeGreaterThan(150);
  });

  it('is identical for the same input (stable demo)', () => {
    expect(buildSampleExport(current, AS_OF)).toBe(csv);
  });

  it('handles a single-device fleet without throwing', () => {
    expect(() => buildSampleExport([makeDevice()], AS_OF)).not.toThrow();
  });
});
