import Dexie, { type Table } from "dexie";
import type { Change, GursRow, Target } from "./gursRows";
import { DATABASES } from "../data/inventory";

/** What a watch follows: a manager's buildings (new buildings appear as added) or fixed targets. */
export type WatchSource = { type: "manager"; managerId: number; koId?: number | null } | { type: "targets"; targets: Target[] };

export interface Watch {
  id?: number;
  name: string;
  source: WatchSource;
  createdAt: string;
  /** GURS copy date of the saved state. */
  snapshot: string;
  rows: GursRow[];
  /** Last comparison with the current copy (cleared when accepted). */
  check?: { at: string; snapshot: string; changes: Change[]; rows: GursRow[] };
}

export const sourceKey = (s: WatchSource) => s.type === "manager"
  ? `upr:${s.managerId}:${s.koId ?? ""}`
  : s.targets.map((t) => `${t.kind}:${t.koId}:${t.number}`).sort().join("|");

class WatchDb extends Dexie {
  watches!: Table<Watch & { skey: string }, number>;
  constructor(name: string) { super(name); this.version(1).stores({ watches: "++id, skey" }); }
}

export function createWatchStore(name: string = DATABASES.watch.name) {
  const db = new WatchDb(name);
  return {
    db,
    list: () => db.watches.orderBy("id").toArray() as Promise<Watch[]>,
    count: () => db.watches.count(),
    find: (s: WatchSource) => db.watches.where("skey").equals(sourceKey(s)).first() as Promise<Watch | undefined>,
    async add(w: Omit<Watch, "id">) { const id = await db.watches.add({ ...w, skey: sourceKey(w.source) }); return { ...w, id }; },
    put: (w: Watch) => db.watches.put({ ...w, skey: sourceKey(w.source) }),
    async accept(id: number) {
      const w = await db.watches.get(id);
      if (!w?.check) return;
      await db.watches.put({ ...w, rows: w.check.rows, snapshot: w.check.snapshot, check: undefined });
    },
    remove: (id: number) => db.watches.delete(id),
    clear: () => db.watches.clear(),
  };
}
export type WatchStore = ReturnType<typeof createWatchStore>;
