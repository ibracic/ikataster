import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { I18nProvider } from "../i18n";
import { ResultsPanel } from "./ResultsPanel";
import { ResultsContext } from "./useResults";
import { createResultsStore } from "./results";
import type { EzkExtract } from "./types";

const x = (type: "part" | "parcel", number: string, owner: string, part?: number, mortgage = false): EzkExtract => ({
  kind: "current", createdAt: "2026-12-01T10:00:00", pending: false, benefits: [],
  property: { type, koId: 999, koName: "VZORČNA VAS", number, ...(part ? { part } : {}), ezkId: 1, label: `999 VZORČNA VAS ${number}${part ? `/${part}` : ""}` },
  owners: [{ positionId: 1, right: "101 - vknjižena lastninska pravica", share: "1/1", holder: { kind: "company", name: owner }, restrictions: [] }],
  rights: mortgage ? [{ id: 1, order: 1, code: 401, category: "mortgage", type: "401 - vknjižena hipoteka", holders: [], positionIds: [1], secondary: [],
    charge: { amount: 1000, currency: "EUR", amountText: "1.000,00 EUR" } }] as EzkExtract["rights"] : [],
});

async function setup() {
  localStorage.setItem("ikataster.lang", "sl");
  localStorage.removeItem("ikataster.resultsView");
  const store = createResultsStore(`rl-${Date.now()}-${Math.random()}`);
  await store.put(x("part", "50", "BETA d.o.o.", 2), "a.pdf");
  await store.put(x("part", "50", "ALFA d.o.o.", 10, true), "b.pdf");
  await store.put(x("parcel", "100/1", "GAMA d.o.o."), "c.pdf");
  render(<MantineProvider><I18nProvider><ResultsContext.Provider value={store}><ResultsPanel /></ResultsContext.Provider></I18nProvider></MantineProvider>);
}

it("groups extracts by building with compact one-line rows", async () => {
  await setup();
  const groups = await screen.findAllByTestId("result-building");
  expect(groups.map((g) => within(g).getByTestId("building-head").textContent)).toEqual([
    expect.stringContaining("999 VZORČNA VAS · Stavba 50 (2)"), expect.stringContaining("999 VZORČNA VAS · Parcele (1)"),
  ]);
  expect(groups[0].querySelector("[data-testid=building-head]")).toHaveTextContent("1 s hipoteko");
  const rows = within(groups[0]).getAllByTestId("result-group");
  expect(rows.map((r) => within(r).getByTestId("result-label").textContent)).toEqual(["50/2", "50/10"]);
  expect(rows[1]).toHaveTextContent("ALFA d.o.o. 1/1");
  // collapse the building group
  fireEvent.click(within(groups[0]).getByTestId("building-head"));
  await waitFor(() => expect(within(groups[0]).queryAllByTestId("result-group")).toHaveLength(0));
});

it("offers a sortable table view", async () => {
  await setup();
  await screen.findAllByTestId("result-building");
  fireEvent.click(screen.getByRole("radio", { name: "Tabela" }));
  const table = await screen.findByTestId("results-table");
  const names = () => within(table).getAllByTestId("results-row").map((r) => within(r).getByTestId("row-owner").textContent);
  expect(names()).toEqual(["BETA d.o.o. 1/1", "ALFA d.o.o. 1/1", "GAMA d.o.o. 1/1"]);
  fireEvent.click(within(table).getByRole("button", { name: /Lastniki/ }));
  expect(names()).toEqual(["ALFA d.o.o. 1/1", "BETA d.o.o. 1/1", "GAMA d.o.o. 1/1"]);
  fireEvent.click(within(table).getByRole("button", { name: /Lastniki/ }));
  expect(names()).toEqual(["GAMA d.o.o. 1/1", "BETA d.o.o. 1/1", "ALFA d.o.o. 1/1"]);
  fireEvent.click(within(table).getByRole("button", { name: /Bremena/ }));
  expect(names()[0]).toBe("ALFA d.o.o. 1/1");
  // expanding a row shows the owner table
  fireEvent.click(within(table).getAllByTestId("results-row")[0].querySelector("button[aria-expanded]")!);
  expect(await within(table).findByTestId("owners-table")).toBeInTheDocument();
  expect(localStorage.getItem("ikataster.resultsView")).toBe("table");
});
