/**
 * WebMCP tools: lets an AI agent in the browser (Chrome/Edge/Opera assistant, or Claude Code via a WebMCP bridge)
 * use iKataster directly instead of clicking through the UI. Everything is answered from the app's GURS copy
 * and the user's own browser storage; nothing is sent anywhere. Downloading land-register extracts stays a
 * manual step (SI-PASS session, daily limit), and owner data from downloaded extracts is not exposed.
 */
import type { GursClient, Ko } from "../gurs/types";
import type { CartInput, CartStore } from "../cart/store";
import { parcelValue, partValue, type KoValues } from "../values";

export interface ToolResult { content: { type: "text"; text: string }[] }
export interface AgentTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  annotations?: { readOnlyHint?: boolean };
  execute(args: Record<string, unknown>): Promise<ToolResult>;
}
export interface ModelContextLike {
  registerTool(tool: AgentTool, o?: { signal?: AbortSignal }): unknown;
}

export interface AgentDeps {
  gurs: GursClient;
  cart: Pick<CartStore, "add" | "list" | "count">;
  values?: (ko: number) => Promise<KoValues | null>;
  /** Shows a property in the app (map + details panel). */
  open?: (kind: "parcel" | "building" | "part", ko: number, number: string) => void;
}

const MAX_ITEMS = 5000;
const ok = (data: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const fail = (error: string) => ok({ error });
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const int = (v: unknown) => { const n = Number(v); return Number.isInteger(n) ? n : null; };

const koProp = { type: "integer", description: "Cadastral municipality (katastrska občina, KO) code, e.g. 657 for MARIBOR GRAD. Use find_ko to get it from a name." };

export function createAgentTools(d: AgentDeps): AgentTool[] {
  let kos: Promise<Ko[]> | null = null;
  const allKos = () => (kos ??= d.gurs.listKos().catch((e) => { kos = null; throw e; }));
  const koName = async (id: number) => (await allKos()).find((k) => k.id === id)?.name ?? "";
  const values = async (ko: number) => (d.values ? d.values(ko).catch(() => null) : null);

  const tools: AgentTool[] = [
    {
      name: "find_ko",
      title: "Find cadastral municipality",
      description: "Finds Slovenian cadastral municipalities (katastrske občine, KO) by name or code. Returns id (code) and name. Most other tools need the KO code.",
      inputSchema: { type: "object", properties: { query: { type: "string", description: "Part of the KO name (diacritics optional) or its code." } }, required: ["query"] },
      annotations: { readOnlyHint: true },
      async execute({ query }) {
        const q = fold(String(query ?? "").trim());
        const list = (await allKos()).filter((k) => String(k.id) === q || fold(k.name).includes(q)).slice(0, 30);
        return ok({ kos: list.map((k) => ({ id: k.id, name: k.name })) });
      },
    },
    {
      name: "search_address",
      title: "Search address",
      description: "Searches Slovenian house numbers, e.g. 'Slovenska ulica 1 Maribor'. Returns matching addresses with the building (KO + building number) at each address.",
      inputSchema: { type: "object", properties: { query: { type: "string", description: "Street, house number and place." } }, required: ["query"] },
      annotations: { readOnlyHint: true },
      async execute({ query }) {
        const found = await d.gurs.searchAddresses(String(query ?? ""), 8);
        const out = [];
        for (const a of found) {
          const b = await d.gurs.buildingAt(a.lon, a.lat).catch(() => null);
          out.push({ address: `${a.label}, ${a.place}`, municipality: a.municipality, building: b ? { ko: b.koId, koName: b.koName, number: b.number } : null });
        }
        return ok({ addresses: out });
      },
    },
    {
      name: "get_parcel",
      title: "Get parcel",
      description: "Returns a land parcel from the GURS land cadastre: area, municipality, land use, intended use (spatial plan), buildings on it and the GURS mass-valuation value in EUR.",
      inputSchema: { type: "object", properties: { ko: koProp, number: { type: "string", description: "Parcel number, e.g. '1587' or '100/1'." } }, required: ["ko", "number"] },
      annotations: { readOnlyHint: true },
      async execute({ ko, number }) {
        const k = int(ko); const n = String(number ?? "").trim();
        if (k === null || !n) return fail("ko (integer) and number are required");
        const p = await d.gurs.findParcel(k, n);
        if (!p) return fail(`Parcel ${k} ${n} not found in the GURS copy`);
        const det = await d.gurs.parcelDetails(p).catch(() => null);
        return ok({
          ko: p.koId, koName: p.koName, number: p.number, areaM2: p.area, municipality: p.municipality ?? null,
          soilQuality: p.soilQuality, landUse: det?.landUse ?? null, intendedUse: det?.intendedUse ?? null,
          spatialPlanUnit: det?.spatialPlanUnit ?? null,
          buildings: (det?.buildings ?? []).map((b) => ({ ko: b.koId, number: b.number, areaOnParcelM2: b.areaOnParcel })),
          valueEur: parcelValue(await values(k), p.number) ?? null,
        });
      },
    },
    {
      name: "get_building",
      title: "Get building",
      description: "Returns a building from the GURS building cadastre with all its parts (flats, business units...): use, areas, floor, address, manager and GURS mass-valuation value per part, plus the parcels it stands on.",
      inputSchema: { type: "object", properties: { ko: koProp, number: { type: "integer", description: "Building number within the KO." } }, required: ["ko", "number"] },
      annotations: { readOnlyHint: true },
      async execute({ ko, number }) {
        const k = int(ko); const n = int(number);
        if (k === null || n === null) return fail("ko and number (integers) are required");
        const b = await d.gurs.findBuilding(k, n);
        if (!b) return fail(`Building ${k}-${n} not found in the GURS copy`);
        const [parts, parcels, v] = await Promise.all([d.gurs.buildingParts(k, n), d.gurs.buildingParcels(k, n).catch(() => []), values(k)]);
        return ok({
          ko: b.koId, koName: b.koName, number: b.number, floors: b.floors, flats: b.flats, businessUnits: b.businessUnits,
          yearBuilt: b.yearBuilt, facadeRenovated: b.facadeRenovated, type: b.type, structure: b.structure,
          parcels: parcels.map((p) => p.number),
          parts: [...parts].sort((a, c) => a.number - c.number).map((p) => ({
            part: p.number, idZnak: `${k}-${n}-${p.number}`, use: p.use, areaM2: p.area, usableAreaM2: p.usableArea,
            floor: p.floor, address: p.address ?? null, manager: p.manager?.name ?? null, commonPart: p.commonPart ?? null,
            valueEur: partValue(v, n, p.number) ?? null,
          })),
        });
      },
    },
    {
      name: "search_managers",
      title: "Search building managers",
      description: "Searches building managers (upravniki) by name, initials, address or place. Returns id, name, address and number of managed building parts.",
      inputSchema: { type: "object", properties: { query: { type: "string", description: "Manager name, initials, address or place." } }, required: ["query"] },
      annotations: { readOnlyHint: true },
      async execute({ query }) {
        const r = await d.gurs.searchManagers(String(query ?? ""));
        return ok({ managers: r.managers.slice(0, 30).map((m) => ({ id: m.id, name: m.name, address: m.address, parts: m.parts })), truncated: r.truncated || r.managers.length > 30 });
      },
    },
    {
      name: "get_manager_buildings",
      title: "Get manager's buildings",
      description: "Lists the buildings a manager manages, with the number of managed parts per building. Optionally only in one KO.",
      inputSchema: { type: "object", properties: { id: { type: "integer", description: "Manager id from search_managers." }, ko: { ...koProp, description: "Optional: only this KO." } }, required: ["id"] },
      annotations: { readOnlyHint: true },
      async execute({ id, ko }) {
        const m = int(id); if (m === null) return fail("id (integer) is required");
        const k = ko === undefined || ko === null ? undefined : int(ko) ?? undefined;
        const p = await d.gurs.managerPortfolio(m, { koId: k });
        if (!p) return fail(`Manager ${m} not found`);
        const names = new Map((await allKos()).map((x) => [x.id, x.name]));
        return ok({
          manager: { id: p.manager.id, name: p.manager.name, address: p.manager.address },
          managedParts: p.parts.length,
          buildings: p.buildings.map((b) => ({ ko: b.koId, koName: names.get(b.koId) ?? "", number: b.number, managedParts: b.parts.length })),
        });
      },
    },
    {
      name: "add_to_extract_list",
      title: "Add to land-register extract list",
      description: "Adds properties to the user's list for land-register (e-ZK) extracts. kind: 'parcel', 'building' (the building as a whole), 'part' (one building part) or 'all_parts' (every part of a building). The download itself is started by the user in the app (SI-PASS login, max 400 extracts per day).",
      inputSchema: {
        type: "object", required: ["items"],
        properties: {
          items: {
            type: "array", maxItems: MAX_ITEMS,
            items: {
              type: "object", required: ["kind", "ko", "number"],
              properties: {
                kind: { type: "string", enum: ["parcel", "building", "part", "all_parts"] },
                ko: koProp,
                number: { type: "string", description: "Parcel number or building number." },
                part: { type: "integer", description: "Building part number (kind 'part' only)." },
              },
            },
          },
        },
      },
      annotations: { readOnlyHint: false },
      async execute({ items }) {
        if (!Array.isArray(items) || !items.length) return fail("items must be a non-empty array");
        if (items.length > MAX_ITEMS) return fail(`at most ${MAX_ITEMS} items per call`);
        const inputs: CartInput[] = []; const notFound: string[] = [];
        for (const raw of items as Record<string, unknown>[]) {
          const kind = String(raw.kind); const k = int(raw.ko); const n = String(raw.number ?? "").trim();
          const label = `${kind} ${k} ${n}${raw.part !== undefined ? `/${raw.part}` : ""}`;
          if (k === null || !n) { notFound.push(label); continue; }
          if (kind === "parcel") {
            const p = await d.gurs.findParcel(k, n);
            if (p) inputs.push({ kind: "parcel", koId: k, koName: p.koName, number: p.number, eid: p.eid, geometry: p.geometry });
            else notFound.push(label);
            continue;
          }
          const b = int(n) === null ? null : await d.gurs.findBuilding(k, Number(n));
          if (!b) { notFound.push(label); continue; }
          if (kind === "building") { inputs.push({ kind: "building", koId: k, koName: b.koName, number: String(b.number), eid: b.eid, geometry: b.geometry }); continue; }
          const parts = await d.gurs.buildingParts(k, b.number);
          const want = kind === "part" ? parts.filter((p) => p.number === int(raw.part)) : kind === "all_parts" ? parts : [];
          if (!want.length) { notFound.push(label); continue; }
          for (const p of want) inputs.push({ kind: "part", koId: k, koName: b.koName, number: String(b.number), part: p.number, eid: p.eid, geometry: b.geometry, note: p.use ?? undefined });
        }
        const added = inputs.length ? await d.cart.add(inputs) : 0;
        return ok({ added, alreadyOnList: inputs.length - added, notFound, listSize: await d.cart.count() });
      },
    },
    {
      name: "get_extract_list",
      title: "Get land-register extract list",
      description: "Returns the properties currently on the user's list for land-register (e-ZK) extracts.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const list = await d.cart.list();
        return ok({ count: list.length, items: list.slice(0, 500).map((i) => ({ kind: i.kind, ko: i.koId, koName: i.koName, number: i.number, part: i.part ?? null, note: i.note ?? null })) });
      },
    },
    {
      name: "show_on_map",
      title: "Show property on the map",
      description: "Opens a parcel or building in the iKataster map with its details panel, so the user can see it.",
      inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["parcel", "building"] }, ko: koProp, number: { type: "string" } }, required: ["kind", "ko", "number"] },
      annotations: { readOnlyHint: true },
      async execute({ kind, ko, number }) {
        const k = int(ko); const n = String(number ?? "").trim();
        if (k === null || !n || (kind !== "parcel" && kind !== "building")) return fail("kind (parcel|building), ko and number are required");
        if (!d.open) return fail("The map is not available");
        d.open(kind, k, n);
        return ok({ shown: `${kind} ${k} ${await koName(k)} ${n}` });
      },
    },
  ];
  return tools;
}

/** The browser's WebMCP entry point (document.modelContext; older previews and bridges used navigator.modelContext). */
export function modelContext(): ModelContextLike | undefined {
  const doc = typeof document !== "undefined" ? (document as unknown as { modelContext?: ModelContextLike }).modelContext : undefined;
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as { modelContext?: ModelContextLike }).modelContext : undefined;
  return doc ?? nav;
}

/** Registers the tools if the browser supports WebMCP. Returns a function that unregisters them. */
export function registerAgentTools(tools: AgentTool[], mc: ModelContextLike | undefined = modelContext()): () => void {
  const ctrl = new AbortController();
  if (!mc?.registerTool) return () => ctrl.abort();
  for (const t of tools) {
    const run = t.execute;
    // Errors go back to the agent as text instead of rejecting.
    const tool = { ...t, execute: (a: Record<string, unknown>) => run(a ?? {}).catch((e: unknown) => fail(String((e as Error)?.message ?? e))) };
    try { void Promise.resolve(mc.registerTool(tool, { signal: ctrl.signal })).catch(() => {}); } catch { /* not allowed here */ }
  }
  return () => ctrl.abort();
}
