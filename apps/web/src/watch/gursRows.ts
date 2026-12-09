import type { GursClient } from "../gurs/types";
import { parcelValue, partValue, type KoValues } from "../values";
import type { Cell, Table } from "../export";

/** What GURS-only data is collected for (no land register involved). */
export type Target = { kind: "building"; koId: number; number: number; /** only these parts (e.g. the ones a manager manages) */ parts?: number[] } | { kind: "parcel"; koId: number; number: string };

/** One building part or parcel as recorded in the GURS copy. */
export interface GursRow {
  /** ID znak: "657-810-1" for parts, "657 100/1" for parcels. */
  key: string;
  kind: "part" | "parcel";
  koId: number; koName: string;
  building: number | null; part: number | null; parcel: string | null;
  address: string | null; use: string | null;
  area: number | null; usable: number | null; floor: string | null;
  manager: string | null; value: number | null;
}

export interface CollectOptions {
  kos?: Map<number, string>;
  /** Mass-valuation values per KO (null = none / not available). */
  values?: (ko: number) => Promise<KoValues | null>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** GURS data for the targets, answered from the app's copy. Targets the copy doesn't know are skipped. */
export async function collectRows(gurs: Pick<GursClient, "buildingParts" | "findParcel" | "bulk">, targets: Target[], o: CollectOptions = {}): Promise<GursRow[]> {
  return gurs.bulk ? gurs.bulk(() => collect(gurs, targets, o)) : collect(gurs, targets, o);
}

async function collect(gurs: Pick<GursClient, "buildingParts" | "findParcel">, targets: Target[], o: CollectOptions): Promise<GursRow[]> {
  const rows: GursRow[] = [];
  const vals = new Map<number, Promise<KoValues | null>>();
  const valuesOf = (ko: number) => {
    if (!o.values) return Promise.resolve(null);
    let p = vals.get(ko);
    if (!p) { p = o.values(ko).catch(() => null); vals.set(ko, p); }
    return p;
  };
  // KO by KO: the copy keeps a few KOs in memory, so ordering avoids reloading files.
  const sorted = [...targets].sort((a, b) => a.koId - b.koId);
  let done = 0;
  for (const t of sorted) {
    if (o.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const koName = o.kos?.get(t.koId) ?? "";
    const v = await valuesOf(t.koId);
    if (t.kind === "building") {
      const parts = await gurs.buildingParts(t.koId, t.number).catch(() => []);
      const only = t.parts ? new Set(t.parts) : null;
      for (const p of [...parts].filter((x) => !only || only.has(x.number)).sort((a, b) => a.number - b.number)) rows.push({
        key: `${t.koId}-${t.number}-${p.number}`, kind: "part", koId: t.koId, koName,
        building: t.number, part: p.number, parcel: null, address: p.address ?? null, use: p.use,
        area: p.area, usable: p.usableArea, floor: p.floor, manager: p.manager?.name ?? null,
        value: partValue(v, t.number, p.number) ?? null,
      });
    } else {
      const p = await gurs.findParcel(t.koId, t.number).catch(() => null);
      if (p) rows.push({
        key: `${t.koId} ${p.number}`, kind: "parcel", koId: t.koId, koName: koName || p.koName,
        building: null, part: null, parcel: p.number, address: null, use: p.extra?.landUse?.join(", ") || null,
        area: p.area, usable: null, floor: null, manager: null, value: parcelValue(v, p.number) ?? null,
      });
    }
    o.onProgress?.(++done, sorted.length);
  }
  return rows;
}

const c = (x: string | number | null | undefined): Cell => x ?? "";

export const FIELD_LABELS = {
  address: "Naslov", use: "Raba", area: "Bruto površina (m²)", usable: "Neto površina (m²)",
  floor: "Etaža", manager: "Upravnik", value: "Posplošena vrednost GURS (EUR)",
} as const;
export type Field = keyof typeof FIELD_LABELS;
const FIELDS = Object.keys(FIELD_LABELS) as Field[];

export function gursTable(rows: GursRow[]): Table {
  return {
    headers: ["ID znak", "KO", "Stavba", "Del", "Parcela", "Ime KO", ...FIELDS.map((f) => FIELD_LABELS[f])],
    rows: rows.map((r) => [r.key, r.koId, c(r.building), c(r.part), c(r.parcel), r.koName, ...FIELDS.map((f) => c(r[f]))]),
  };
}

export interface Change { key: string; type: "added" | "removed" | "changed"; fields: { field: Field; before: string | number | null; after: string | number | null }[] }

/** Differences between a saved state and the current one, in ID znak order. */
export function diffRows(before: GursRow[], after: GursRow[]): Change[] {
  const old = new Map(before.map((r) => [r.key, r]));
  const now = new Map(after.map((r) => [r.key, r]));
  const out: Change[] = [];
  for (const [k, a] of now) {
    const b = old.get(k);
    if (!b) { out.push({ key: k, type: "added", fields: [] }); continue; }
    const fields = FIELDS.filter((f) => b[f] !== a[f] && !(f === "value" && (b[f] == null || a[f] == null)))
      .map((f) => ({ field: f, before: b[f], after: a[f] }));
    if (fields.length) out.push({ key: k, type: "changed", fields });
  }
  for (const k of old.keys()) if (!now.has(k)) out.push({ key: k, type: "removed", fields: [] });
  return out.sort((x, y) => x.key.localeCompare(y.key, "sl", { numeric: true }));
}

const TYPE_LABEL = { added: "novo", removed: "odstranjeno", changed: "spremenjeno" } as const;

/** One row per changed field (added/removed parts: one row). */
export function changesTable(changes: Change[], after: GursRow[], before: GursRow[]): Table {
  const addr = new Map([...before, ...after].map((r) => [r.key, r.address]));
  return {
    headers: ["ID znak", "Sprememba", "Podatek", "Prej", "Zdaj", "Naslov"],
    rows: changes.flatMap((ch) => ch.fields.length
      ? ch.fields.map((f) => [ch.key, TYPE_LABEL[ch.type], FIELD_LABELS[f.field], c(f.before), c(f.after), c(addr.get(ch.key))])
      : [[ch.key, TYPE_LABEL[ch.type], "", "", "", c(addr.get(ch.key))]]),
  };
}
