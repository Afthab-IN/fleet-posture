import { describe, expect, it } from 'vitest';
import { addDays, daysBetween } from './dates';
import { AS_OF } from './fixtures';
import { evaluateFleet } from './scoring';
import { WEEKS, generateSeed, installDate, patchStateAt, releasesBetween } from './seed';

const seed = generateSeed(AS_OF);
const current = seed.snapshots[seed.snapshots.length - 1]?.devices ?? [];

describe('seeded fleet', () => {
  it('is deterministic for the same date and seed', () => {
    expect(JSON.stringify(generateSeed(AS_OF))).toBe(JSON.stringify(seed));
  });

  it('has about 180 current devices with unique ids and hostnames', () => {
    expect(current.length).toBeGreaterThanOrEqual(175);
    expect(current.length).toBeLessThanOrEqual(190);
    expect(new Set(current.map((d) => d.id)).size).toBe(current.length);
    expect(new Set(current.map((d) => d.hostname)).size).toBe(current.length);
  });

  it('covers every platform, every location and the required edge cases', () => {
    const platforms = new Set(current.map((d) => d.platform));
    expect([...platforms].sort()).toEqual(['ipados', 'linux', 'macos', 'windows']);
    expect(new Set(current.map((d) => d.location)).size).toBe(10);
    expect(current.some((d) => d.osName === 'Windows 11 Home')).toBe(true);
    expect(current.filter((d) => d.osName.startsWith('Windows 10')).length).toBeGreaterThan(5);
    const ghost = current.find((d) => d.userStatus === 'departed' && daysBetween(d.lastCheckIn, AS_OF) >= 60);
    expect(ghost, 'a departed employee device silent for 60+ days').toBeDefined();
    expect(current.some((d) => d.encryption === 'suspended')).toBe(true);
    expect(current.some((d) => d.localAdmins.length > 0)).toBe(true);
  });

  it('produces twelve weekly snapshots ending today', () => {
    expect(seed.snapshots).toHaveLength(WEEKS);
    seed.snapshots.forEach((s, i) => {
      expect(s.takenAt).toBe(addDays(AS_OF, -7 * (WEEKS - 1 - i)));
    });
  });

  it('never shows a device before it was enrolled', () => {
    for (const s of seed.snapshots) for (const d of s.devices) expect(d.enrolledAt <= s.takenAt).toBe(true);
  });

  it('includes devices that were retired during the window and new devices that arrived', () => {
    const first = new Set(seed.snapshots[0]?.devices.map((d) => d.id));
    const last = new Set(current.map((d) => d.id));
    const retired = [...first].filter((id) => !last.has(id));
    const arrived = [...last].filter((id) => !first.has(id));
    expect(retired.length).toBeGreaterThan(3);
    expect(arrived.length).toBeGreaterThan(3);
  });

  it('dates are internally consistent on every snapshot', () => {
    for (const s of seed.snapshots) {
      for (const d of s.devices) {
        expect(d.lastCheckIn <= s.takenAt, d.hostname).toBe(true);
        expect(d.lastPatchedAt <= d.lastCheckIn, d.hostname).toBe(true);
        if (d.missingCriticalPatches === 0) expect(d.oldestMissingPatchDays).toBeNull();
        else expect(d.oldestMissingPatchDays).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('tells an improvement story: the fleet score rises over the window but not in a straight line', () => {
    const scores = seed.snapshots.map(
      (s) => evaluateFleet(s.devices, [], seed.exceptions, { asOf: s.takenAt }).score,
    );
    expect(scores[scores.length - 1]).toBeGreaterThan((scores[0] ?? 0) + 8);
    const dips = scores.slice(1).filter((s, i) => s < (scores[i] ?? 0));
    expect(dips.length).toBeGreaterThan(0);
  });

  it('seeds exceptions in each state, including one already expired', () => {
    expect(seed.exceptions.length).toBeGreaterThanOrEqual(5);
    expect(seed.exceptions.some((e) => e.expiresOn < AS_OF)).toBe(true);
    expect(seed.exceptions.some((e) => e.revokedAt)).toBe(true);
    for (const e of seed.exceptions) expect(current.some((d) => d.id === e.deviceId)).toBe(true);
  });
});

describe('patch model', () => {
  it('Windows releases land on the second and fourth Tuesday', () => {
    const rel = releasesBetween('windows', '2026-12-01', '2026-12-31');
    expect(rel.map((r) => r.date)).toEqual(['2026-12-08', '2026-12-22']);
    expect(rel[0]?.critical).toBeGreaterThan(0);
    expect(rel[1]?.critical).toBe(0);
  });
  it('a prompt device has nothing pending once it has installed the latest release', () => {
    const s = patchStateAt('windows', { kind: 'prompt', lag: 2 }, '2026-12-30', '2026-12-30', '2025-01-01');
    expect(s.lastPatchedAt).toBe('2026-12-24');
    expect(s.missingCriticalPatches).toBe(0);
  });
  it('a stuck device accumulates critical patches until IT resumes it, then catches up', () => {
    const stuck = { kind: 'stuck' as const, lag: 2, stuckFrom: '2026-10-01' };
    const s = patchStateAt('windows', stuck, '2026-12-30', '2026-12-30', '2025-01-01');
    expect(s.missingCriticalPatches).toBeGreaterThanOrEqual(3);
    expect(s.lastPatchedAt < '2026-10-01').toBe(true);
    expect(installDate({ date: '2026-11-10', critical: 2 }, { ...stuck, resumedAt: '2026-12-15' })).toBe(
      '2026-12-15',
    );
  });
  it('an offline device reports only what it knew at its last check-in', () => {
    const s = patchStateAt('windows', { kind: 'prompt', lag: 2 }, '2026-12-30', '2026-12-01', '2025-01-01');
    expect(s.lastPatchedAt <= '2026-12-01').toBe(true);
    expect(s.missingCriticalPatches).toBe(0);
  });
});
