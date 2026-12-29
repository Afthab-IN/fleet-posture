import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { localIsoDate, maxDate } from '../domain/dates';
import { generateSeed } from '../domain/seed';
import { evaluateFleet, type FleetEvaluation } from '../domain/scoring';
import type { PolicyException, RuleConfig, Snapshot, Ticket } from '../domain/types';
import { DATA_VERSION, FleetDb } from './db';

export interface DataState {
  snapshots: Snapshot[];
  exceptions: PolicyException[];
  tickets: Ticket[];
  rules: RuleConfig[];
  seededOn: string;
}

export interface EvaluatedSnapshot {
  snapshot: Snapshot;
  evaluation: FleetEvaluation;
}

export interface Store extends DataState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  persistent: boolean;
  today: string;
  /** All snapshots, oldest first, evaluated with the current baseline. */
  series: EvaluatedSnapshot[];
  current: EvaluatedSnapshot | null;
  previous: EvaluatedSnapshot | null;
  exceptionsAsOf: string;
  setRules(rules: RuleConfig[]): Promise<void>;
  addException(ex: PolicyException): Promise<void>;
  revokeException(id: string): Promise<void>;
  addTickets(tickets: Ticket[]): Promise<void>;
  updateTicket(id: string, patch: Partial<Ticket>): Promise<void>;
  addSnapshot(snapshot: Snapshot): Promise<void>;
  deleteSnapshot(id: string): Promise<void>;
  resetDemo(): Promise<void>;
  toast(message: string): void;
  toasts: { id: number; message: string }[];
}

const StoreContext = createContext<Store | null>(null);

function seedState(today: string): DataState {
  const s = generateSeed(today);
  return { snapshots: s.snapshots, exceptions: s.exceptions, tickets: s.tickets, rules: [], seededOn: today };
}

async function loadOrSeed(db: FleetDb, today: string): Promise<DataState> {
  const version = await db.meta.get('version');
  if (version?.value !== DATA_VERSION) {
    const fresh = seedState(today);
    await writeAll(db, fresh);
    return fresh;
  }
  const [snapshots, exceptions, tickets, rules, seeded] = await Promise.all([
    db.snapshots.orderBy('takenAt').toArray(),
    db.exceptions.toArray(),
    db.tickets.toArray(),
    db.rules.toArray(),
    db.meta.get('seededOn'),
  ]);
  return { snapshots, exceptions, tickets, rules, seededOn: seeded?.value ?? today };
}

async function writeAll(db: FleetDb, state: DataState): Promise<void> {
  await db.transaction('rw', [db.snapshots, db.exceptions, db.tickets, db.rules, db.meta], async () => {
    await Promise.all([db.snapshots.clear(), db.exceptions.clear(), db.tickets.clear(), db.rules.clear()]);
    await db.snapshots.bulkPut(state.snapshots);
    await db.exceptions.bulkPut(state.exceptions);
    await db.tickets.bulkPut(state.tickets);
    await db.rules.bulkPut(state.rules);
    await db.meta.bulkPut([
      { key: 'version', value: DATA_VERSION },
      { key: 'seededOn', value: state.seededOn },
    ]);
  });
}

const sortSnapshots = (s: Snapshot[]) =>
  [...s].sort((a, b) =>
    a.takenAt === b.takenAt ? (a.source === 'seed' ? -1 : 1) : a.takenAt < b.takenAt ? -1 : 1,
  );

export function StoreProvider({ children }: { children: ReactNode }) {
  const today = useMemo(() => localIsoDate(new Date()), []);
  const dbRef = useRef<FleetDb | null>(null);
  const [data, setData] = useState<DataState | null>(null);
  const [status, setStatus] = useState<Store['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((message: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = new FleetDb();
        await db.open();
        dbRef.current = db;
        const state = await loadOrSeed(db, today);
        if (!cancelled) {
          setData({ ...state, snapshots: sortSnapshots(state.snapshots) });
          setStatus('ready');
        }
      } catch (e) {
        // Private browsing or blocked storage: run in memory so the demo still works.
        if (cancelled) return;
        try {
          dbRef.current = null;
          setPersistent(false);
          setData(seedState(today));
          setStatus('ready');
        } catch (inner) {
          setError(inner instanceof Error ? inner.message : String(e));
          setStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [today]);

  const persist = useCallback(async (fn: (db: FleetDb) => Promise<unknown>) => {
    const db = dbRef.current;
    if (!db) return;
    try {
      await fn(db);
    } catch (e) {
      setError(`Could not save to this browser's storage: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  const series = useMemo<EvaluatedSnapshot[]>(() => {
    if (!data) return [];
    const last = data.snapshots[data.snapshots.length - 1];
    return data.snapshots.map((snapshot) => ({
      snapshot,
      evaluation: evaluateFleet(snapshot.devices, data.rules, data.exceptions, {
        asOf: snapshot.takenAt,
        // The latest snapshot honours exceptions as of today, so expiries take effect without a new export.
        exceptionsAsOf: snapshot === last ? maxDate(today, snapshot.takenAt) : snapshot.takenAt,
      }),
    }));
  }, [data, today]);

  const store = useMemo<Store>(() => {
    const d = data ?? { snapshots: [], exceptions: [], tickets: [], rules: [], seededOn: today };
    const current = series[series.length - 1] ?? null;
    const previous = series[series.length - 2] ?? null;
    const update = (fn: (prev: DataState) => DataState) => setData((prev) => (prev ? fn(prev) : prev));
    return {
      ...d,
      status,
      error,
      persistent,
      today,
      series,
      current,
      previous,
      exceptionsAsOf: current ? maxDate(today, current.snapshot.takenAt) : today,
      toasts,
      toast,
      async setRules(rules) {
        update((p) => ({ ...p, rules }));
        await persist(async (db) => {
          await db.rules.clear();
          await db.rules.bulkPut(rules);
        });
      },
      async addException(ex) {
        update((p) => ({ ...p, exceptions: [...p.exceptions, ex] }));
        await persist((db) => db.exceptions.put(ex));
      },
      async revokeException(id) {
        update((p) => ({
          ...p,
          exceptions: p.exceptions.map((e) => (e.id === id ? { ...e, revokedAt: today } : e)),
        }));
        await persist(async (db) => {
          const row = await db.exceptions.get(id);
          if (row) await db.exceptions.put({ ...row, revokedAt: today });
        });
      },
      async addTickets(tickets) {
        update((p) => ({ ...p, tickets: [...p.tickets, ...tickets] }));
        await persist((db) => db.tickets.bulkPut(tickets));
      },
      async updateTicket(id, patch) {
        update((p) => ({ ...p, tickets: p.tickets.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
        await persist(async (db) => {
          const row = await db.tickets.get(id);
          if (row) await db.tickets.put({ ...row, ...patch });
        });
      },
      async addSnapshot(snapshot) {
        update((p) => ({ ...p, snapshots: sortSnapshots([...p.snapshots, snapshot]) }));
        await persist((db) => db.snapshots.put(snapshot));
      },
      async deleteSnapshot(id) {
        update((p) => ({ ...p, snapshots: p.snapshots.filter((s) => s.id !== id) }));
        await persist((db) => db.snapshots.delete(id));
      },
      async resetDemo() {
        const fresh = seedState(today);
        setData(fresh);
        await persist((db) => writeAll(db, fresh));
        toast('Demo data reset to the seeded Cedarline fleet.');
      },
    };
  }, [data, series, status, error, persistent, today, toasts, toast, persist]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
