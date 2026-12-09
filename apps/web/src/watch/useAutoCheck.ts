import { useEffect, useRef } from "react";
import { useGurs } from "../gurs/instance";
import { ValuesContext, valuesInstance } from "../values";
import { useContext } from "react";
import { checkWatch, needsCheck } from "./check";
import { useWatches } from "./instance";
import { useCopyDate } from "./useCopyDate";

/** Compare watched data when the app opens on a newer GURS copy. Returns watches with unseen changes. */
export function useWatchAutoCheck() {
  const gurs = useGurs();
  const valuesCtx = useContext(ValuesContext);
  const date = useCopyDate();
  const { store, watches } = useWatches();
  const running = useRef(false);
  useEffect(() => {
    const due = watches.filter((w) => needsCheck(w, date));
    if (!due.length || running.current) return;
    running.current = true;
    (async () => {
      const kos = new Map((await gurs.listKos().catch(() => [])).map((k) => [k.id, k.name]));
      for (const w of due) await checkWatch(store, gurs, w, { kos, values: (ko) => (valuesCtx ?? valuesInstance()).get(ko), snapshot: date }).catch(() => undefined);
    })().finally(() => { running.current = false; });
  }, [watches, date, gurs, store]);
  return watches.filter((w) => (w.check?.changes.length ?? 0) > 0).length;
}
