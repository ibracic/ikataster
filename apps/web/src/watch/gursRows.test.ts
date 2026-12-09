import { describe, expect, it } from "vitest";
import { testCadastre } from "../test/cadastre";
import { changesTable, collectRows, diffRows, gursTable, type GursRow } from "./gursRows";

const kos = new Map([[657, "MARIBOR GRAD"], [683, "TEZNO"]]);

describe("GURS data rows (no land register)", () => {
  it("lists the parts of a building with ID znak, use, areas and manager from the copy", async () => {
    const { client } = testCadastre();
    const rows = await collectRows(client, [{ kind: "building", koId: 657, number: 1639 }], { kos });
    expect(rows.length).toBeGreaterThanOrEqual(17);
    expect(rows[0]).toMatchObject({ key: "657-1639-1", kind: "part", koId: 657, koName: "MARIBOR GRAD", building: 1639, part: 1 });
    expect(typeof rows[0].area).toBe("number");
    expect(rows.some((r) => /GOKOP/.test(r.manager ?? ""))).toBe(true);
    const t = gursTable(rows);
    expect(t.headers.slice(0, 4)).toEqual(["ID znak", "KO", "Stavba", "Del"]);
    expect(t.rows).toHaveLength(rows.length);
  });

  it("limits a building to the given parts", async () => {
    const { client } = testCadastre();
    const rows = await collectRows(client, [{ kind: "building", koId: 657, number: 1639, parts: [2, 3] }], { kos });
    expect(rows.map((r) => r.key)).toEqual(["657-1639-2", "657-1639-3"]);
  });

  it("adds parcels with their area and skips targets the copy doesn't know", async () => {
    const { client } = testCadastre();
    const rows = await collectRows(client, [{ kind: "parcel", koId: 657, number: "1587" }, { kind: "building", koId: 657, number: 999999 }], { kos });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "657 1587", kind: "parcel", parcel: "1587" });
    expect(rows[0].area).toBeGreaterThan(0);
  });
});

const row = (key: string, x: Partial<GursRow> = {}): GursRow => ({
  key, kind: "part", koId: 657, koName: "MARIBOR GRAD", building: 810, part: Number(key.split("-")[2]), parcel: null,
  address: "Ulica 1", use: "stanovanje", area: 50, usable: 45, floor: "1", manager: "UPRAVNIK d.o.o.", value: 100000, ...x,
});

describe("changes between two GURS states", () => {
  it("reports changed fields, new and removed parts; unchanged parts are not listed", () => {
    const before = [row("657-810-1"), row("657-810-2"), row("657-810-3")];
    const after = [row("657-810-1"), row("657-810-2", { usable: 47.5, use: "poslovni prostor" }), row("657-810-4")];
    const ch = diffRows(before, after);
    expect(ch).toEqual([
      { key: "657-810-2", type: "changed", fields: [{ field: "use", before: "stanovanje", after: "poslovni prostor" }, { field: "usable", before: 45, after: 47.5 }] },
      { key: "657-810-3", type: "removed", fields: [] },
      { key: "657-810-4", type: "added", fields: [] },
    ]);
    const t = changesTable(ch, after, before);
    expect(t.headers).toEqual(["ID znak", "Sprememba", "Podatek", "Prej", "Zdaj", "Naslov"]);
    expect(t.rows).toContainEqual(["657-810-2", "spremenjeno", "Neto površina (m²)", 45, 47.5, "Ulica 1"]);
    expect(t.rows).toContainEqual(["657-810-4", "novo", "", "", "", "Ulica 1"]);
  });

  it("ignores a value that was unknown on one side (valuations not loaded)", () => {
    expect(diffRows([row("657-810-1", { value: null })], [row("657-810-1")])).toEqual([]);
  });
});

it("doesn't save the KO files it reads as offline pins (bulk exports would fill browser storage)", async () => {
  const { client, store } = testCadastre();
  await collectRows(client, [{ kind: "building", koId: 657, number: 1639 }, { kind: "building", koId: 683, number: 784 }]);
  await new Promise((r) => setTimeout(r, 20));
  expect(await store.getPin(657)).toBeFalsy();
  expect(await store.getPin(683)).toBeFalsy();
  // a normal lookup still pins its KO
  const other = testCadastre();
  await other.client.findBuilding(657, 1639);
  await new Promise((r) => setTimeout(r, 20));
  expect(await other.store.getPin(657)).toBeTruthy();
});
