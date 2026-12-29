import { toCsv } from './csv';
import { addDays } from './dates';
import { playbookFor } from './playbooks';
import { getRule } from './rules';
import type { DeviceEvaluation, Location, Severity, Ticket, TicketPriority } from './types';

export const PRIORITY_FOR: Record<Severity, TicketPriority> = {
  critical: 'P1',
  high: 'P2',
  medium: 'P3',
  low: 'P4',
};

/** Days to resolve, by priority (Cedarline IT service levels). */
export const DUE_DAYS: Record<TicketPriority, number> = { P1: 2, P2: 7, P3: 14, P4: 30 };

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low'];

/** Who picks up tickets: the IT team splits sites, desktop support takes tablets. */
export function assigneeFor(location: Location, platform: string): string {
  if (platform === 'ipados') return 'Lena Park';
  if (
    ['Asheville NC (HQ)', 'Boone NC', 'Knoxville TN', 'Chattanooga TN', 'Remote (Revenue Cycle)'].includes(
      location,
    )
  ) {
    return 'Marcus Oyelaran';
  }
  return 'Lena Park';
}

export function nextTicketNumber(existing: readonly Ticket[]): number {
  return existing.reduce((max, t) => Math.max(max, Number(t.id.replace(/\D/g, '')) || 0), 1000) + 1;
}

/**
 * Turn failing checks into remediation tickets: one per device covering every failing rule
 * in scope. Priority follows the worst severity; the description carries the playbook steps
 * for that device's platform so the technician does not need this app open.
 */
export function buildTickets(
  evaluations: readonly DeviceEvaluation[],
  opts: { asOf: string; existing: readonly Ticket[]; ruleFilter?: readonly string[] },
): Ticket[] {
  let n = nextTicketNumber(opts.existing);
  const openKeys = new Set(
    opts.existing
      .filter((t) => t.status !== 'resolved')
      .flatMap((t) => t.ruleIds.map((r) => `${t.deviceId}|${r}`)),
  );
  const out: Ticket[] = [];
  for (const e of evaluations) {
    const failing = e.failing.filter(
      (c) =>
        (!opts.ruleFilter || opts.ruleFilter.includes(c.ruleId)) &&
        !openKeys.has(`${e.device.id}|${c.ruleId}`),
    );
    if (failing.length === 0) continue;
    failing.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
    const worst = failing[0]?.severity ?? 'low';
    const priority = PRIORITY_FOR[worst];
    const names = failing.map((c) => getRule(c.ruleId).name);
    const title =
      failing.length === 1
        ? `${e.device.hostname}: ${names[0]}`
        : `${e.device.hostname}: ${names[0]} (+${failing.length - 1} more)`;
    const lines: string[] = [
      `Device ${e.device.hostname} (${e.device.osName} ${e.device.osVersion}), ${e.device.location}, user ${e.device.assignedUser ?? 'none'}.`,
      `Posture score ${e.score}/100.`,
      '',
    ];
    for (const c of failing) {
      const rule = getRule(c.ruleId);
      const pb = playbookFor(c.ruleId);
      lines.push(
        `[${c.ruleId}] ${rule.name} (${c.severity}). Found: ${c.observed}. Expected: ${c.expected}.`,
      );
      pb.steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`));
      const cmds = pb.commands[e.device.platform] ?? [];
      for (const cmd of cmds.slice(0, 2)) lines.push(`  ${cmd.label}: ${cmd.code.replace(/\n/g, ' ; ')}`);
      lines.push(`  Done when: ${pb.verify}`);
      lines.push('');
    }
    out.push({
      id: `FP-${n++}`,
      createdAt: opts.asOf,
      deviceId: e.device.id,
      hostname: e.device.hostname,
      assignedUser: e.device.assignedUser,
      location: e.device.location,
      ruleIds: failing.map((c) => c.ruleId),
      title,
      description: lines.join('\n').trim(),
      priority,
      assignee: assigneeFor(e.device.location, e.device.platform),
      status: 'open',
      dueOn: addDays(opts.asOf, DUE_DAYS[priority]),
    });
  }
  return out;
}

export function ticketsToCsv(tickets: readonly Ticket[]): string {
  return toCsv([
    [
      'Ticket',
      'Created',
      'Priority',
      'Status',
      'Due',
      'Assignee',
      'Hostname',
      'Location',
      'Device user',
      'Rules',
      'Title',
      'Description',
    ],
    ...tickets.map((t) => [
      t.id,
      t.createdAt,
      t.priority,
      t.status,
      t.dueOn,
      t.assignee,
      t.hostname,
      t.location,
      t.assignedUser ?? '',
      t.ruleIds.join(' '),
      t.title,
      t.description,
    ]),
  ]);
}

export function isOverdue(t: Ticket, asOf: string): boolean {
  return t.status !== 'resolved' && t.dueOn < asOf;
}
