let version = '';
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();
export const snapshot = () => version;
export const subscribeSnapshot = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const versioned = (url: string, date = version) => date ? `${url}?v=${date}` : url;
export function checkSnapshot() {
  return pending ??= (async () => {
    try {
      const r = await fetch('/mirror/index.json', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!r.ok) return;
      const { date } = await r.json();
      if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date > version && new Date(date).toISOString().slice(0,10) === date) {
        version = date;
        listeners.forEach(fn => fn());
      }
    } catch { /* Offline: retain the last usable generation. */ }
  })().finally(() => { pending = undefined; });
}
