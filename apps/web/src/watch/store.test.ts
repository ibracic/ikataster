import { expect, it } from "vitest";
import { testCadastre } from "../test/cadastre";
import { createWatchStore } from "./store";
import { checkWatch, needsCheck, startWatch } from "./check";

it("watches a manager: saves the state, compares with newer copies, accepts the new state", async () => {
  const { client } = testCadastre();
  const store = createWatchStore(`w-${Math.random()}`);
  const w = await startWatch(store, client, { name: "GOKOP", source: { type: "manager", managerId: 1298 } }, { snapshot: "2026-12-05" });
  expect(w.rows).toHaveLength(18); // parts managed by GOKOP: 17 in 657/1639 + 1 in 683/784
  expect(await store.find({ type: "manager", managerId: 1298 })).toBeTruthy();
  expect(needsCheck(w, "2026-12-05")).toBe(false);
  expect(needsCheck(w, "2026-12-12")).toBe(true);

  const same = await checkWatch(store, client, w, { snapshot: "2026-12-12" });
  expect(same.check).toMatchObject({ snapshot: "2026-12-12", changes: [] });
  expect(needsCheck(same, "2026-12-12")).toBe(false);

  // simulate an older saved state that differs from GURS now
  const saved = (await store.list())[0];
  saved.rows[0] = { ...saved.rows[0], usable: 1 };
  await store.put(saved);
  const ch = await checkWatch(store, client, saved, { snapshot: "2026-12-19" });
  expect(ch.check!.changes).toEqual([expect.objectContaining({ key: saved.rows[0].key, type: "changed" })]);
  await store.accept(saved.id!);
  const after = (await store.list())[0];
  expect(after.snapshot).toBe("2026-12-19");
  expect(after.check).toBeUndefined();
  expect(after.rows[0].usable).not.toBe(1);
  await store.remove(after.id!);
  expect(await store.list()).toEqual([]);
});
