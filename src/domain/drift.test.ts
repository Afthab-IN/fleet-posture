import { describe, expect, it } from 'vitest';
import { deviceHistory, diffFleets } from './drift';
import { AS_OF, makeDevice } from './fixtures';
import { evaluateFleet } from './scoring';

const ev = (devices: ReturnType<typeof makeDevice>[], asOf = AS_OF) =>
  evaluateFleet(devices, [], [], { asOf });

describe('diffFleets', () => {
  const stay = makeDevice({ id: 'S', hostname: 'S' });
  const fixA = makeDevice({ id: 'F', hostname: 'F', encryption: 'off' });
  const fixB = makeDevice({ id: 'F', hostname: 'F' });
  const worseA = makeDevice({ id: 'W', hostname: 'W', firewallEnabled: false });
  const worseB = makeDevice({ id: 'W', hostname: 'W', edr: 'disabled' }); // fixed firewall but lost EDR
  const gone = makeDevice({ id: 'G', hostname: 'G' });
  const fresh = makeDevice({ id: 'N', hostname: 'N', screenLockMinutes: null });

  const a = ev([stay, fixA, worseA, gone], '2026-12-23');
  const b = ev([stay, fixB, worseB, fresh]);
  const d = diffFleets(a, b);

  it('finds new and gone devices', () => {
    expect(d.added.map((e) => e.device.id)).toEqual(['N']);
    expect(d.removed.map((e) => e.device.id)).toEqual(['G']);
  });
  it('a device with any new failure is "worsened" even if something else was fixed', () => {
    expect(d.worsened).toHaveLength(1);
    expect(d.worsened[0]).toMatchObject({
      id: 'W',
      newFailures: ['EDR-01'],
      resolved: ['FW-01'],
      from: 94,
      to: 60,
    });
  });
  it('a device with only fixes is "improved"', () => {
    expect(d.improved).toHaveLength(1);
    expect(d.improved[0]).toMatchObject({
      id: 'F',
      resolved: ['ENC-01'],
      from: 60,
      to: 100,
      bandTo: 'healthy',
    });
  });
  it('counts unchanged devices and per-check totals', () => {
    expect(d.unchanged).toBe(1);
    expect(d.fixedChecks).toBe(2);
    expect(d.newFailedChecks).toBe(1);
  });
  it('reports per-rule failing deltas and the fleet score delta', () => {
    expect(d.rules.find((r) => r.ruleId === 'ENC-01')).toMatchObject({ from: 1, to: 0, delta: -1 });
    expect(d.rules.find((r) => r.ruleId === 'LCK-01')).toMatchObject({ from: 0, to: 1, delta: 1 });
    expect(d.scoreDelta).toBe(Math.round((b.score - a.score) * 10) / 10);
  });
  it('diffing a fleet against itself reports nothing', () => {
    const same = diffFleets(b, b);
    expect(same.added.length + same.removed.length + same.worsened.length + same.improved.length).toBe(0);
    expect(same.scoreDelta).toBe(0);
  });
});

describe('deviceHistory', () => {
  it('tracks first sighting, changes, steady weeks and disappearance', () => {
    const x1 = makeDevice({ id: 'X', firewallEnabled: false });
    const x2 = makeDevice({ id: 'X' });
    const series = [
      { snapshotId: 's0', evaluation: ev([], '2026-12-02') },
      { snapshotId: 's1', evaluation: ev([x1], '2026-12-09') },
      { snapshotId: 's2', evaluation: ev([x2], '2026-12-16') },
      { snapshotId: 's3', evaluation: ev([x2], '2026-12-23') },
      { snapshotId: 's4', evaluation: ev([], AS_OF) },
    ];
    const h = deviceHistory('X', series);
    expect(h.map((p) => p.event)).toEqual(['absent', 'first-seen', 'changed', 'steady', 'gone']);
    expect(h[1]?.newFailures).toEqual(['FW-01']);
    expect(h[2]?.resolved).toEqual(['FW-01']);
    expect(h[2]?.score).toBe(100);
    expect(h[4]?.score).toBeNull();
  });
});
