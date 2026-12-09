import { useSyncExternalStore } from "react";
import { snapshot, subscribeSnapshot } from "../mirror/snapshot";
import { mirror } from "../gurs/instance";

/** Date of the GURS copy in use ("" until known). */
export const copyDate = () => snapshot() || mirror.date() || "";
export const useCopyDate = () => useSyncExternalStore(subscribeSnapshot, copyDate);
export const fmtDate = (d: string, lang: string) => d ? new Date(d).toLocaleDateString(lang === "sl" ? "sl-SI" : "en-GB") : "";
