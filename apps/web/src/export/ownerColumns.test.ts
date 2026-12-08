import { ownerTable, cadastreForRecords, exportFileName } from ".";
import type { ResultRecord } from "../ezk/results";
import type { EzkExtract } from "../ezk/types";

const ex = {
  kind: "current", createdAt: "2026-12-01T10:00:00", pending: false,
  property: { type: "part", koId: 999, koName: "VZORČNA VAS", number: "50", part: 2, ezkId: 1, label: "999 VZORČNA VAS 50/2" },
  owners: [
    { positionId: 1, right: "101 - vknjižena lastninska pravica", share: "1/2", holder: { kind: "company", name: "ALFA d.o.o." }, restrictions: [{ id: 7, type: "409 - vknjižena služnost stanovanja" }] },
    { positionId: 2, right: "101 - vknjižena lastninska pravica", share: "1/2", holder: { kind: "company", name: "BETA d.o.o." }, restrictions: [] },
  ],
  rights: [{ id: 7, order: 1, code: 409, category: "easement", type: "409 - vknjižena služnost stanovanja", holders: [{ kind: "person", name: "Janez Novak" }], positionIds: [1], secondary: [] }],
  benefits: [
    { id: 8, code: 105, type: "105 - solastnina na splošnih skupnih delih stavbe v etažni lastnini", share: "121/500", on: "999 VZORČNA VAS stavba 50" },
    { id: 9, code: 106, type: "106 - lastnina na skupnem delu stavbe", share: "242/1000", on: "999 VZORČNA VAS stavba 50 del stavbe 7" },
  ],
} as unknown as EzkExtract;
const rec = { key: "part:999:50:2", extract: ex, addedAt: 0 } as ResultRecord;

it("adds GURS use/areas, co-ownership share and easements per owner", async () => {
  const gurs = { buildingParts: vi.fn(async () => [{ number: 2, use: "stanovanje", area: 159, usableArea: 140.2 }]), findParcel: vi.fn() };
  const cad = await cadastreForRecords([rec], gurs as never);
  const t = ownerTable([rec], undefined, undefined, cad);
  const col = (h: string) => t.headers.indexOf(h);
  for (const h of ["Raba dela (GURS)", "Bruto površina GURS (m²)", "Neto površina GURS (m²)", "Solastniški delež", "Št. služnosti", "Služnosti"]) expect(col(h)).toBeGreaterThan(-1);
  const [a, b] = t.rows;
  expect([a[col("Raba dela (GURS)")], a[col("Bruto površina GURS (m²)")], a[col("Neto površina GURS (m²)")]]).toEqual(["stanovanje", 159, 140.2]);
  expect(a[col("Solastniški delež")]).toBe("121/500; 242/1000 (999 VZORČNA VAS stavba 50 del stavbe 7)");
  expect([a[col("Št. služnosti")], a[col("Služnosti")]]).toEqual([1, "vknjižena služnost stanovanja (Janez Novak)"]);
  expect([b[col("Št. služnosti")], b[col("Služnosti")]]).toEqual([0, ""]);
  expect(gurs.buildingParts).toHaveBeenCalledTimes(1);
});

const common = (n: number, holders: [string, string][]) => ({
  key: `part:999:50:${n}`, addedAt: 0,
  extract: { ...ex, property: { ...ex.property, part: n, label: `999 VZORČNA VAS 50/${n}`, address: "skupna raba, Vzorčna ulica 6 2000 Maribor - dostava" },
    rights: [], benefits: [{ id: 1, code: 105, type: "105 - x", share: "0/0", on: "999 VZORČNA VAS stavba 50" }],
    owners: holders.map(([name, share], i) => ({ positionId: i + 1, right: "101 - x", share, holder: { kind: "ownerOf", name }, restrictions: [] })) },
}) as unknown as ResultRecord;

it("puts a common part owned by other parts on one row and drops 0/0 shares", () => {
  const t = ownerTable([common(7, [["999 VZORČNA VAS 50/1", "242/1000"], ["999 VZORČNA VAS 50/2", "758/1000"]])]);
  expect(t.rows).toHaveLength(1);
  const col = (h: string) => t.headers.indexOf(h);
  expect(t.rows[0][col("Imetnik")]).toBe("50/1 (242/1000); 50/2 (758/1000)");
  expect(t.rows[0][col("Delež")]).toBe("");
  expect(t.rows[0][col("Solastniški delež")]).toBe("");
});

it("names the export after the property", () => {
  const withAddr = { ...rec, extract: { ...ex, property: { ...ex.property, address: "št. 1, v pritličju, Kopitarjeva ulica 6 2000 Maribor - dostava" } } } as ResultRecord;
  expect(exportFileName([withAddr, common(7, [])], "2026-12-08")).toBe("999-VZORCNA-VAS_stavba-50_Kopitarjeva-ulica-6-Maribor_2026-12-08");
  const parcel = { key: "parcel:999:100/1", addedAt: 0, extract: { ...ex, property: { type: "parcel", koId: 999, koName: "VZORČNA VAS", number: "100/1", label: "x" } } } as unknown as ResultRecord;
  expect(exportFileName([parcel], "2026-12-08")).toBe("999-VZORCNA-VAS_parcela-100-1_2026-12-08");
  const other = { ...parcel, key: "parcel:998:5", extract: { ...parcel.extract, property: { ...parcel.extract.property, koId: 998, koName: "TESTNI KRAJ", number: "5" } } } as ResultRecord;
  expect(exportFileName([parcel, withAddr], "2026-12-08")).toBe("999-VZORCNA-VAS_2-nepremicnini_2026-12-08");
  expect(exportFileName([parcel, other, withAddr], "2026-12-08")).toBe("ikataster_3-nepremicnine_2026-12-08");
});
