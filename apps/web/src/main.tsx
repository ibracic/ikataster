import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { MantineProvider, createTheme } from "@mantine/core";
import "@mantine/core/styles.css";
import { router } from "./router";
import { I18nProvider } from "./i18n";
import { registerServiceWorker } from "./sw/cacheStatus";
import { queueStore } from "./queue/instance";
import { migrateFromParcela } from "./data/rename";
import { initErrorReporting } from "./errors/report";
import { migrateLegacyStores } from "./local/db";
import { gursStore } from "./local/instance";

import { checkSnapshot } from "./mirror/snapshot";
import { GursContext, useSnapshotClient } from "./gurs/instance";
function SnapshotRouter() {
  return <GursContext.Provider value={useSnapshotClient()}><RouterProvider router={router} /></GursContext.Provider>;
}
const initialSnapshot = checkSnapshot();
document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkSnapshot(); });
window.addEventListener('focus', checkSnapshot);
window.addEventListener('online', checkSnapshot);
initErrorReporting();

registerServiceWorker();

const theme = createTheme({ primaryColor: "teal", fontFamily: "Inter, system-ui, -apple-system, sans-serif", defaultRadius: "md" });

// quota lives in IndexedDB now (migrated from localStorage once); load it before the first render
void migrateFromParcela().then(() => migrateLegacyStores(gursStore).catch((e) => console.warn("store migration failed", e))).then(() => queueStore.hydrate()).catch(() => undefined).then(() => initialSnapshot).then(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <I18nProvider>
        <SnapshotRouter />
      </I18nProvider>
    </MantineProvider>
  </StrictMode>,
));
