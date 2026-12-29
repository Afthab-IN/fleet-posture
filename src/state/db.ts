import Dexie, { type Table } from 'dexie';
import type { PolicyException, RuleConfig, Snapshot, Ticket } from '../domain/types';

export interface MetaRow {
  key: string;
  value: string;
}

/** IndexedDB schema. Everything stays in this browser; nothing is sent anywhere. */
export class FleetDb extends Dexie {
  snapshots!: Table<Snapshot, string>;
  exceptions!: Table<PolicyException, string>;
  tickets!: Table<Ticket, string>;
  rules!: Table<RuleConfig, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super('fleet-posture');
    this.version(1).stores({
      snapshots: 'id, takenAt',
      exceptions: 'id, deviceId, ruleId',
      tickets: 'id, deviceId, status',
      rules: 'ruleId',
      meta: 'key',
    });
  }
}

export const DATA_VERSION = '3';
