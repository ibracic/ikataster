import { snapshot, subscribeSnapshot, versioned } from "../mirror/snapshot";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { GursClient } from "./types";
import { createLiveGurs } from "./live";
import { offlineStore } from "../offline/instance";
import { createMirror } from "../mirror/data";
import { withCopy } from "../cadastre/copy";

/** Static GURS copy published with the app (see scripts/mirror). */
export const mirror = createMirror();

/** Default client: the app's own GURS copy for everything it contains; live GURS only for an old KO file's parcel EUP. */
export const GursContext = createContext<GursClient>(withCopy(createLiveGurs(), mirror, offlineStore));
const fallback = withCopy(createLiveGurs(), mirror, offlineStore);
export const useGurs = () => useContext(GursContext);
export function useSnapshotClient() {
  const date = useSyncExternalStore(subscribeSnapshot, snapshot);
  return useMemo(() => date ? withCopy(createLiveGurs(), createMirror({ fetch: url => fetch(versioned(String(url), date)) }), offlineStore) : fallback, [date]);
}
