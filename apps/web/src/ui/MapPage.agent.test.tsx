import { describe, expect, it, vi, afterEach } from "vitest";
import { screen } from "@testing-library/react";
import { renderAt, cartCount } from "../test/renderMap";
import type { AgentTool } from "../agent/tools";

vi.mock("../map/MapView", () => ({ MapView: () => null }));

describe("WebMCP tools on the map page", () => {
  afterEach(() => { delete (document as unknown as { modelContext?: unknown }).modelContext; });

  it("registers tools; an agent can open a building and add its parts to the list", async () => {
    const tools = new Map<string, AgentTool>();
    (document as unknown as { modelContext: unknown }).modelContext = { registerTool: (t: AgentTool) => { tools.set(t.name, t); } };
    renderAt("/");
    await vi.waitFor(() => expect(tools.has("show_on_map")).toBe(true));
    await tools.get("show_on_map")!.execute({ kind: "building", ko: 657, number: "1639" });
    expect(await screen.findByTestId("building-panel", {}, { timeout: 5000 })).toBeInTheDocument();
    const r = JSON.parse((await tools.get("add_to_extract_list")!.execute({ items: [{ kind: "all_parts", ko: 657, number: "1639" }] })).content[0].text);
    expect(r.added).toBe(18);
    await cartCount("18", 5000);
  });
});
