import { zipSync, strToU8 } from "fflate";
import type { ResultRecord } from "../ezk/results";
import type { Geometry } from "geojson";
import type { Holder, Right } from "../ezk/types";
import type { BuildingPart, GursClient } from "../gurs/types";

export type Cell = string | number;
export interface Table { headers: string[]; rows: Cell[][] }

const safe = (s: string) => s.replace(/[\/\\]/g, "-").replace(/[^\p{L}\p{N}._-]+/gu, "_");

/** "388_100-1_2026-09-28.pdf" — KO, parcel/building number (+ part), extract date. */
export function pdfFileName(r: ResultRecord): string {
  const p = r.extract.property;
  const num = p.part != null ? `${p.number}-${p.part}` : p.number ?? String(p.ezkId ?? "nepremicnina");
  const date = r.extract.createdAt?.slice(0, 10) ?? "";
  return safe([p.koId ?? "x", num, date].filter(Boolean).join("_")) + ".pdf";
}

export type Pdfs = Map<string, Uint8Array>;

/** Unique relative paths "pdf/<name>" for records whose PDF is available. */
export function pdfPaths(records: ResultRecord[], pdfs: Pdfs = new Map()): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const r of records) {
    if (!pdfs.has(r.key)) continue;
    let name = pdfFileName(r);
    for (let i = 2; used.has(name); i++) name = pdfFileName(r).replace(/\.pdf$/, `_${i}.pdf`);
    used.add(name);
    out.set(r.key, `pdf/${name}`);
  }
  return out;
}

const HOLDER_KIND = { person: "oseba", company: "podjetje", ownerOf: "vsakokratni lastnik" } as const;
const CATEGORY = { mortgage: "hipoteka", easement: "služnost", note: "zaznamba", other: "pravica" } as const;
const noCode = (s?: string) => (s ?? "").replace(/^\d+ - /, "");
const holderText = (h: Holder) =>
  h.kind === "company" && h.companyId ? `${h.name} (${h.companyId})` : h.kind === "ownerOf" ? `vsakokratni lastnik: ${h.name}` : h.name;


/** Values: result key -> GURS generalised value (EUR). */
export type Values = Map<string, number>;


/** GURS cadastre facts per result key (from the local copy). */
export interface CadastreFacts { eid?: string; use?: string | null; area?: number | null; usable?: number | null }
export type Cadastre = Map<string, CadastreFacts>;

/** Looks up use + gross/net area for part records (and area for parcels); failures leave cells empty. */
export async function cadastreForRecords(records: ResultRecord[], gurs: Pick<GursClient, "buildingParts" | "findParcel"> & Partial<Pick<GursClient, "findBuilding">>): Promise<Cadastre> {
  const out: Cadastre = new Map();
  const parts = new Map<string, Promise<BuildingPart[]>>();
  for (const r of records) {
    const p = r.extract.property;
    if (!p.koId || !p.number) continue;
    try {
      if (p.type === "part" && p.part != null) {
        const k = `${p.koId}:${p.number}`;
        if (!parts.has(k)) parts.set(k, gurs.buildingParts(p.koId, Number(p.number)).catch(() => []));
        const x = (await parts.get(k)!).find((d) => d.number === p.part);
        if (x) out.set(r.key, { eid: x.eid, use: x.use, area: x.area, usable: x.usableArea });
      } else if (p.type === "parcel") {
        const x = await gurs.findParcel(p.koId, p.number);
        if (x) out.set(r.key, { eid: x.eid, area: x.area });
      } else if (p.type === "building" && gurs.findBuilding) {
        const x = await gurs.findBuilding(p.koId, Number(p.number));
        if (x) out.set(r.key, { eid: x.eid });
      }
    } catch { /* leave empty */ }
  }
  return out;
}

const verb = (type: string) => type.replace(/^\d+ - /, "");
function coOwnership(x: ResultRecord["extract"]) {
  return (x.benefits ?? []).filter((b) => (b.code === 105 || b.code === 106) && b.share)
    .filter((b) => !/^0\//.test(b.share!)).map((b) => (b.code === 105 ? b.share! : `${b.share} (${b.on})`)).join("; ");
}
function easements(x: ResultRecord["extract"], positionId: number) {
  return (x.rights ?? []).filter((r) => r.category === "easement" && (!r.positionIds?.length || r.positionIds.includes(positionId)))
    .map((r) => `${verb(r.type)}${r.holders?.length ? ` (${r.holders.map((h) => h.name).join(", ")})` : ""}`);
}

/** e-ZK "ID znak": part 657-810-1, building 657-810, parcel 657 100/1 — the link between the sheets. */
export function idZnak(r: Pick<ResultRecord, "extract" | "key">): string {
  const p = r.extract.property;
  if (!p.koId || !p.number) return p.label || r.key;
  return p.type === "parcel" ? `${p.koId} ${p.number}` : p.type === "part" ? `${p.koId}-${p.number}-${p.part}` : `${p.koId}-${p.number}`;
}
/** "657 MARIBOR GRAD 810/1" (owner of a common part) -> "657-810-1". */
function ownerOfId(name: string) {
  const m = name.match(/^(\d+) .*?(\d+)\/(\d+)$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : name;
}
const TYPE = { parcel: "parcela", building: "stavba", part: "del stavbe", other: "" } as const;

/** Sheet 1: one row per property (key ID znak). */
export function propertyTable(records: ResultRecord[], pdfs?: Pdfs, values?: Values, cadastre?: Cadastre): Table {
  const paths = pdfPaths(records, pdfs);
  const headers = ["ID znak", "GURS EID", "Nepremičnina", "k.o.", "Ime k.o.", "Stavba", "Del stavbe", "Parcela", "Vrsta", "Naslov",
    "Raba dela (GURS)", "Bruto površina GURS (m²)", "Neto površina GURS (m²)", "Posplošena vrednost GURS (EUR)",
    "Solastniški delež", "Št. lastnikov", "Št. hipotek", "Št. služnosti", "Nerešena zadeva", "Datum izpisa", "PDF"];
  const rows = records.map((r): Cell[] => {
    const p = r.extract.property, c = cadastre?.get(r.key) ?? {}, rights = r.extract.rights ?? [];
    const isParcel = p.type === "parcel";
    return [idZnak(r), c.eid ?? "", p.label, p.koId ?? "", p.koName ?? "", isParcel ? "" : p.number ?? "", p.part ?? "", isParcel ? p.number ?? "" : "",
      TYPE[p.type] || noCode(p.typeLabel), p.address ?? "", c.use ?? "", c.area ?? "", c.usable ?? "", values?.get(r.key) ?? "",
      coOwnership(r.extract), r.extract.owners.length, rights.filter((x) => x.category === "mortgage").length,
      rights.filter((x) => x.category === "easement").length, r.extract.pending ? "da" : "ne", r.extract.createdAt?.slice(0, 10) ?? "", paths.get(r.key) ?? ""];
  });
  return { headers, rows };
}

/** Sheet 2: one row per owner, linked by ID znak. Owners of common parts are other parts (their ID znak). */
export function ownerTable(records: ResultRecord[]): Table {
  const headers = ["ID znak", "Imetnik", "Tip imetnika", "Delež", "Rojen", "Matična št.", "Naslov imetnika", "Vrsta pravice", "Omejitve", "Št. služnosti", "Služnosti"];
  const rows: Cell[][] = [];
  for (const r of records) for (const o of r.extract.owners) {
    const h = o.holder, es = easements(r.extract, o.positionId);
    rows.push([idZnak(r), h.kind === "ownerOf" ? ownerOfId(h.name) : h.name, HOLDER_KIND[h.kind], o.share,
      h.kind === "person" ? h.birthDate ?? "" : "", h.kind === "company" ? h.companyId ?? "" : "", "address" in h ? h.address ?? "" : "",
      noCode(o.right), o.restrictions.map((x) => noCode(x.type)).join("; "), es.length, es.join("; ")]);
  }
  return { headers, rows };
}

export function rightsTable(records: ResultRecord[], pdfs?: Pdfs): Table {
  const paths = pdfPaths(records, pdfs);
  const headers = ["ID znak", "ID pravice", "Nadrejena pravica", "Vrsta", "Opis vrste", "Začetek učinkovanja", "Imetniki",
    "Znesek", "Valuta", "Obresti", "Zapadlost", "Tip zapadlosti", "Glavna nepremičnina", "Dodatni opis", "PDF"];
  const rows: Cell[][] = [];
  const add = (r: ResultRecord, x: Right, parent?: Right) => {
    rows.push([
      idZnak(r), x.id, parent ? String(parent.id) : "", CATEGORY[x.category], x.type, x.since?.replace("T", " ") ?? "",
      x.holders.map(holderText).join("; "), x.charge?.amount ?? "", x.charge?.currency ?? "", x.charge?.interest ?? "",
      x.charge?.maturityDate ?? "", noCode(x.charge?.maturityType), x.mainProperty ?? "", x.description ?? "", paths.get(r.key) ?? "",
    ]);
    for (const s of x.secondary) add(r, s, x);
  };
  for (const r of records) for (const x of r.extract.rights ?? []) add(r, x);
  return { headers, rows };
}

/** CSV for Excel in Slovenian locale: UTF-8 BOM, ";" separator, decimal comma, CRLF. */
export function toCsv(t: Table): string {
  const cell = (v: Cell) => {
    const s = typeof v === "number" ? String(v).replace(".", ",") : v;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [t.headers, ...t.rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

export async function toXlsx(sheets: { name: string; table: Table }[]): Promise<Uint8Array> {
  const { default: writeXlsxFile } = await import("write-excel-file/universal");
  const blob = await writeXlsxFile(sheets.map(({ name, table }) => ({
    sheet: name,
    stickyRowsCount: 1,
    data: [
      table.headers.map((h) => ({ value: h, fontWeight: "bold" as const })),
      ...table.rows.map((r) => r.map((v) => (v === "" ? null : { value: v }))),
    ],
    columns: table.headers.map((h) => ({ width: /opis/i.test(h) ? 60 : /Imetnik|Nepremičnina|Naslov/.test(h) ? 32 : 14 })),
  })) as never).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

/** IndexedDB round-trips may hand back a view from another realm (or a plain indexed object in tests). */
function toBytes(x: unknown): Uint8Array {
  if (x instanceof Uint8Array) return x;
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (x && typeof x === "object" && "byteLength" in (x as object) === false) {
    const o = x as Record<string, number> & { length?: number };
    return Uint8Array.from(typeof o.length === "number" ? Array.from(o as ArrayLike<number>) : Object.values(o));
  }
  return new Uint8Array(x as ArrayBuffer);
}

/** Properties with a known outline (from the cart, same key) as GeoJSON with owner summary. */
export function propertiesGeoJson(records: ResultRecord[], geometries: Map<string, Geometry | null>, pdfs?: Pdfs) {
  const paths = pdfPaths(records, pdfs);
  const features = records.flatMap((r) => {
    const g = geometries.get(r.key);
    if (!g) return [];
    const x = r.extract;
    const mortgages = (x.rights ?? []).filter((q) => q.category === "mortgage");
    return [{
      type: "Feature" as const, geometry: g,
      properties: {
        nepremicnina: x.property.label, ko: x.property.koId, stevilka: x.property.number, del: x.property.part ?? null,
        lastniki: x.owners.map((o) => `${o.holder.name} (${o.share})`).join("; "),
        hipoteke: mortgages.length, bremena: (x.rights ?? []).length, datum_izpisa: x.createdAt?.slice(0, 10) ?? null,
        pdf: paths.get(r.key) ?? null,
      },
    }];
  });
  return { type: "FeatureCollection" as const, features };
}

export interface ExportResult { zip: Uint8Array; missingPdf: string[]; fileName: string }

/** ZIP: podatki.xlsx (Nepremičnine, Lastniki, Bremena), nepremicnine.csv, lastniki.csv, bremena.csv and the original PDFs under pdf/. */
export async function buildExportZip(
  records: ResultRecord[], opts: { date?: string; pdfs?: Pdfs; geometries?: Map<string, Geometry | null>; values?: Values; cadastre?: Cadastre } = {},
): Promise<ExportResult> {
  const pdfs = opts.pdfs ?? new Map();
  const props = propertyTable(records, pdfs, opts.values, opts.cadastre);
  const owners = ownerTable(records);
  const rights = rightsTable(records, pdfs);
  const paths = pdfPaths(records, pdfs);
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    "podatki.xlsx": [await toXlsx(sheets(props, owners, rights)), { level: 0 }],
    "nepremicnine.csv": strToU8(toCsv(props)),
    "lastniki.csv": strToU8(toCsv(owners)),
    "bremena.csv": strToU8(toCsv(rights)),
  };
  if (opts.geometries) {
    const geo = propertiesGeoJson(records, opts.geometries, pdfs);
    if (geo.features.length) files["nepremicnine.geojson"] = strToU8(JSON.stringify(geo));
  }
  for (const r of records) {
    const path = paths.get(r.key);
    const bytes = pdfs.get(r.key);
    if (path && bytes) files[path] = [toBytes(bytes), { level: 0 }];
  }
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  return {
    zip: zipSync(files as never),
    missingPdf: records.filter((r) => !pdfs.has(r.key)).map((r) => r.extract.property.label),
    fileName: `ikataster-izvoz-${date}.zip`,
  };
}

const slug = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Street + town from an extract address ("št. 1, v pritličju, Kopitarjeva ulica 6 2000 Maribor - dostava"). */
function street(a?: string) {
  const m = a?.match(/([\p{L}][\p{L} .]*? \d+[a-zA-Z]?) \d{4} ([\p{L}][\p{L} ]*?)(?: - |$)/u);
  return m ? `${m[1]} ${m[2]}` : "";
}
/** Export file name from the exported properties: KO + building/parcel (+ street) or KO + count. */
export function exportFileName(records: ResultRecord[], date: string) {
  const props = records.map((r) => r.extract.property);
  const kos = [...new Set(props.map((p) => `${p.koId ?? ""} ${p.koName ?? ""}`.trim()))];
  const targets = new Set(props.map((p) => `${p.type === "parcel" ? "parcela" : "stavba"} ${p.number}`));
  const n = targets.size;
  const count = `${n}-${n === 1 ? "nepremicnina" : n === 2 ? "nepremicnini" : n <= 4 ? "nepremicnine" : "nepremicnin"}`;
  let parts: string[];
  if (kos.length !== 1) parts = ["ikataster", count];
  else if (n === 1) parts = [kos[0], [...targets][0], street(props.find((p) => street(p.address))?.address)];
  else parts = [kos[0], count];
  return [...parts.filter(Boolean).map(slug), date].join("_");
}

/** The three linked workbook sheets. */
export const sheets = (props: Table, owners: Table, rights: Table) =>
  [{ name: "Nepremičnine", table: props }, { name: "Lastniki", table: owners }, { name: "Bremena", table: rights }];
