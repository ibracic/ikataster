import type { GursClient } from "../gurs/types";
import { collectRows, diffRows, type CollectOptions, type Target } from "./gursRows";
import type { Watch, WatchSource, WatchStore } from "./store";

type Client = Pick<GursClient, "buildingParts" | "findParcel" | "managerPortfolio">;

export async function resolveTargets(gurs: Client, s: WatchSource): Promise<Target[]> {
  if (s.type === "targets") return s.targets;
  const p = await gurs.managerPortfolio(s.managerId);
  return (p?.buildings ?? []).filter((b) => !s.koId || b.koId === s.koId).map((b) => ({ kind: "building", koId: b.koId, number: b.number, parts: b.parts.map((p) => p.part) }));
}

export async function startWatch(store: WatchStore, gurs: Client, w: { name: string; source: WatchSource }, o: CollectOptions & { snapshot: string }) {
  const rows = await collectRows(gurs, await resolveTargets(gurs, w.source), o);
  return store.add({ ...w, createdAt: new Date().toISOString(), snapshot: o.snapshot, rows });
}

/** Compare the saved state with the current copy and store the result on the watch. */
export async function checkWatch(store: WatchStore, gurs: Client, w: Watch, o: CollectOptions & { snapshot: string }): Promise<Watch> {
  const rows = await collectRows(gurs, await resolveTargets(gurs, w.source), o);
  const next: Watch = { ...w, check: { at: new Date().toISOString(), snapshot: o.snapshot, changes: diffRows(w.rows, rows), rows } };
  await store.put(next);
  return next;
}

/** A watch needs a check when the copy is newer than what it last saw. */
export const needsCheck = (w: Watch, snapshot: string) => !!snapshot && (w.check?.snapshot ?? w.snapshot) < snapshot;
