import { describe, expect, it, vi } from "vitest";
import { testCadastre } from "../test/cadastre";
import { createCartStore } from "../cart/store";
import { createAgentTools, registerAgentTools, type AgentTool } from "./tools";

const setup = () => {
  const cart = createCartStore(`agent-cart-${Math.random()}`);
  const open = vi.fn();
  const tools = createAgentTools({
    gurs: testCadastre().client, cart,
    values: async () => ({ ko: 657, date: "2026-12-05", p: { "1587": 123456 }, d: { "1639/1": 50000 } }),
    open,
  });
  const run = (name: string, args: Record<string, unknown> = {}) => {
    const t = tools.find((x) => x.name === name) as AgentTool;
    return t.execute(args).then((r) => JSON.parse(r.content[0].text));
  };
  return { cart, open, tools, run };
};

describe("agent tools (WebMCP)", () => {
  it("expose valid schemas and mark read-only tools", () => {
    const { tools } = setup();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["find_ko", "get_parcel", "get_building", "search_managers", "get_manager_buildings", "add_to_extract_list", "get_extract_list", "show_on_map"]));
    for (const t of tools) expect(t.inputSchema.type).toBe("object");
    expect(tools.find((t) => t.name === "get_building")!.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "add_to_extract_list")!.annotations?.readOnlyHint).toBe(false);
  });

  it("looks up a KO, a parcel with value and a building with parts from the copy", async () => {
    const { run } = setup();
    expect((await run("find_ko", { query: "maribor" })).kos[0]).toMatchObject({ id: expect.any(Number) });
    const p = await run("get_parcel", { ko: 657, number: "1587" });
    expect(p).toMatchObject({ ko: 657, number: "1587", valueEur: 123456 });
    const b = await run("get_building", { ko: 657, number: 1639 });
    expect(b.parts.length).toBe(18);
    expect(b.parts[0]).toMatchObject({ part: 1, valueEur: 50000 });
    expect((await run("get_parcel", { ko: 657, number: "99999/9" })).error).toMatch(/not found/i);
  });

  it("finds a manager and its managed buildings", async () => {
    const { run } = setup();
    const m = await run("search_managers", { query: "gokop" });
    expect(m.managers[0]).toMatchObject({ id: 1298 });
    const port = await run("get_manager_buildings", { id: 1298 });
    expect(port.buildings).toEqual(expect.arrayContaining([expect.objectContaining({ ko: 657, number: 1639, managedParts: 17 })]));
  });

  it("adds parts, whole buildings and parcels to the extract list without duplicates", async () => {
    const { run, cart } = setup();
    const r = await run("add_to_extract_list", { items: [{ kind: "part", ko: 657, number: "1639", part: 1 }, { kind: "parcel", ko: 657, number: "1587" }, { kind: "parcel", ko: 657, number: "99999/9" }] });
    expect(r).toMatchObject({ added: 2, notFound: ["parcel 657 99999/9"] });
    expect((await run("add_to_extract_list", { items: [{ kind: "all_parts", ko: 657, number: "1639" }] })).added).toBe(17);
    expect(await cart.count()).toBe(19);
    expect((await run("get_extract_list")).count).toBe(19);
  });

  it("opens a property in the app", async () => {
    const { run, open } = setup();
    await run("show_on_map", { kind: "building", ko: 657, number: "1639" });
    expect(open).toHaveBeenCalledWith("building", 657, "1639");
  });

  it("registers on document.modelContext and unregisters on abort", async () => {
    const { tools } = setup();
    const registered: string[] = []; let signal: AbortSignal | undefined;
    const mc = { registerTool: vi.fn(async (t: AgentTool, o?: { signal?: AbortSignal }) => { registered.push(t.name); signal = o?.signal; }) };
    const stop = registerAgentTools(tools, mc);
    await Promise.resolve();
    expect(registered.length).toBe(tools.length);
    stop();
    expect(signal?.aborted).toBe(true);
    expect(registerAgentTools(tools, undefined)).toBeTypeOf("function");
  });
});
