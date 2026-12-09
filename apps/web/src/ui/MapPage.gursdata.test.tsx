import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import { renderAt } from "../test/renderMap";
import { checkSnapshot } from "../mirror/snapshot";
import { watchStore } from "../watch/instance";

vi.mock("../map/MapView", () => ({ MapView: () => <div data-testid="map" /> }));

// The copy date comes from /mirror/index.json, as in production.
beforeAll(async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ date: "2026-12-05" }))) as typeof fetch;
  await checkSnapshot();
  globalThis.fetch = real;
});
afterEach(() => watchStore.clear());

describe("GURS data without land register", () => {
  it("exports a manager's building parts to Excel from the copy (no eZK)", async () => {
    const files: { name: string; bytes: Uint8Array }[] = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = ((b: Blob) => { void b.arrayBuffer().then((x) => files.push({ name: "", bytes: new Uint8Array(x) })); return "blob:x"; }) as typeof URL.createObjectURL;
    try {
      renderAt("/?upr=1298");
      const panel = await screen.findByTestId("manager-panel");
      fireEvent.click(await within(panel).findByRole("button", { name: "Podatki GURS v Excel" }));
      const preview = await screen.findByTestId("gurs-export-preview");
      expect(await within(preview).findByTestId("gurs-export-count", {}, { timeout: 5000 })).toHaveTextContent("Delov stavb: 18 · Stanje GURS: 5. 12. 2026");
      expect(within(preview).getByText(/^GOKOP.*_GURS_2026-12-05\.xlsx$/)).toBeInTheDocument();
      fireEvent.click(within(preview).getByRole("button", { name: "Izvozi Excel" }));
      await waitFor(() => expect(files.length).toBe(1));
      expect(String.fromCharCode(files[0].bytes[0], files[0].bytes[1])).toBe("PK");
    } finally { URL.createObjectURL = orig; }
  });

  it("watches a building and lists it under Podatki", async () => {
    renderAt("/?ko=657&st=130");
    const panel = await screen.findByTestId("building-panel");
    fireEvent.click(await within(panel).findByRole("button", { name: "Spremljaj spremembe" }));
    expect(await within(panel).findByTestId("watch-started", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await within(panel).findByRole("button", { name: "Spremljano" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Podatki" }));
    const card = await screen.findByTestId("watch-card");
    expect(card).toHaveTextContent("657 MARIBOR GRAD · Stavba 130");
    expect(card).toHaveTextContent("61 delov");
    expect(card).toHaveTextContent("Čaka na nove podatke GURS");
    fireEvent.click(within(card).getByRole("button", { name: "Preveri zdaj" }));
    expect(await within(card).findByTestId("watch-status", {}, { timeout: 5000 })).toHaveTextContent("Brez sprememb");
  });
});
