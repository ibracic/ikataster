import { createContext, useContext } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { createWatchStore, type Watch, type WatchStore } from "./store";

export const watchStore = createWatchStore();
export const WatchContext = createContext<WatchStore>(watchStore);
export function useWatches(): { store: WatchStore; watches: Watch[] } {
  const store = useContext(WatchContext);
  const watches = useLiveQuery(() => store.list(), [store]) ?? [];
  return { store, watches };
}
