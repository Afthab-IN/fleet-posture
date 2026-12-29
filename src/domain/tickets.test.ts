import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';
import { AS_OF, makeDevice } from './fixtures';
import { evaluateFleet } from './scoring';
import { buildTickets, isOverdue, nextTicketNumber, ticketsToCsv } from './tickets';
import type { Ticket } from './types';

const fleet = evaluateFleet(
  [
    makeDevice({ id: 'A', hostname: 'CL-AVL-LT010', encryption: 'off', firewallEnabled: false }),
    makeDevice({ id: 'B', hostname: 'CL-CLT-LT011', location: 'Charlotte NC', screenLockMinutes: 30 }),
    makeDevice({ id: 'C', hostname: 'CL-CLT-LT012' }),
  ],
  [],
  [],
  { asOf: AS_OF },
);

describe('buildTickets', () => {
  const tickets = buildTickets(fleet.devices, { asOf: AS_OF, existing: [] });

  it('creates one ticket per failing device and none for compliant ones', () => {
    expect(tickets.map((t) => t.hostname)).toEqual(['CL-AVL-LT010', 'CL-CLT-LT011']);
  });
  it('sets priority from the worst failing severity and the due date from the SLA', () => {
    expect(tickets[0]).toMatchObject({ priority: 'P1', dueOn: '2027-01-01', ruleIds: ['ENC-01', 'FW-01'] });
    expect(tickets[1]).toMatchObject({ priority: 'P3', dueOn: '2027-01-13', ruleIds: ['LCK-01'] });
  });
  it('writes a self-contained description with the real commands for the platform', () => {
    expect(tickets[0]?.description).toContain('manage-bde -status C:');
    expect(tickets[0]?.description).toContain('Set-NetFirewallProfile');
    expect(tickets[0]?.title).toBe('CL-AVL-LT010: Disk encryption on (+1 more)');
  });
  it('routes by site', () => {
    expect(tickets[0]?.assignee).toBe('Marcus Oyelaran');
    expect(tickets[1]?.assignee).toBe('Lena Park');
  });
  it('numbers after existing tickets and skips checks that already have an open ticket', () => {
    const existing: Ticket[] = [{ ...(tickets[0] as Ticket), id: 'FP-1040', ruleIds: ['ENC-01'] }];
    const next = buildTickets(fleet.devices, { asOf: AS_OF, existing });
    expect(next[0]?.id).toBe('FP-1041');
    expect(next[0]?.ruleIds).toEqual(['FW-01']);
    expect(next[0]?.priority).toBe('P3');
  });
  it('a resolved ticket does not block a new one', () => {
    const existing: Ticket[] = [{ ...(tickets[0] as Ticket), status: 'resolved' }];
    expect(buildTickets(fleet.devices, { asOf: AS_OF, existing })[0]?.ruleIds).toEqual(['ENC-01', 'FW-01']);
  });
  it('can be limited to selected rules', () => {
    const only = buildTickets(fleet.devices, { asOf: AS_OF, existing: [], ruleFilter: ['FW-01'] });
    expect(only.map((t) => t.ruleIds)).toEqual([['FW-01']]);
  });
  it('exports to CSV with one row per ticket', () => {
    const rows = parseCsv(ticketsToCsv(tickets));
    expect(rows).toHaveLength(3);
    expect(rows[0]?.[0]).toBe('Ticket');
    expect(rows[1]?.[0]).toBe(tickets[0]?.id);
  });
  it('knows when a ticket is overdue', () => {
    const t = tickets[0] as Ticket;
    expect(isOverdue(t, '2027-01-01')).toBe(false);
    expect(isOverdue(t, '2027-01-02')).toBe(true);
    expect(isOverdue({ ...t, status: 'resolved' }, '2027-02-01')).toBe(false);
  });
  it('starts numbering at FP-1001', () => {
    expect(nextTicketNumber([])).toBe(1001);
  });
});
