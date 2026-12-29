import { describe, expect, it } from 'vitest';
import { AS_OF, makeDevice } from './fixtures';
import { buildReport } from './report';
import { evaluateFleet } from './scoring';

describe('leadership report', () => {
  const now = evaluateFleet(
    [
      makeDevice({ id: 'A', encryption: 'off' }),
      makeDevice({ id: 'B', encryption: 'off', location: 'Boone NC' }),
      makeDevice({ id: 'C', firewallEnabled: false, location: 'Boone NC' }),
      makeDevice({ id: 'D', firewallEnabled: false }),
      makeDevice({ id: 'E', firewallEnabled: false }),
    ],
    [],
    [],
    { asOf: AS_OF },
  );
  const before = evaluateFleet([makeDevice({ id: 'A', encryption: 'off', firewallEnabled: false })], [], [], {
    asOf: '2026-12-02',
  });
  const r = buildReport(now, before, [], AS_OF);

  it('ranks top risks by severity-weighted failing devices, not raw counts', () => {
    expect(r.topRisks.map((t) => t.ruleId)).toEqual(['ENC-01', 'FW-01']);
    expect(r.topRisks[0]).toMatchObject({ failing: 2, risk: 80 });
    expect(r.topRisks[1]).toMatchObject({ failing: 3, risk: 18 });
    expect(r.topRisks[0]?.hipaa).toContain('164.312(a)(2)(iv)');
  });
  it('summarises only locations that have devices', () => {
    expect(r.locations.map((l) => l.location)).toEqual(['Asheville NC (HQ)', 'Boone NC']);
    expect(r.locations[1]).toMatchObject({ devices: 2, score: 77, atRisk: 1 });
  });
  it('includes what was fixed since the baseline', () => {
    expect(r.drift?.added.map((e) => e.device.id).sort()).toEqual(['B', 'C', 'D', 'E']);
    expect(r.drift?.improved.map((x) => x.id)).toEqual(['A']);
  });
});
