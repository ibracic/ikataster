import { useContext, useEffect, useRef } from "react";
import type { GursClient } from "../gurs/types";
import type { CartStore } from "../cart/store";
import { ValuesContext, valuesInstance } from "../values";
import { createAgentTools, registerAgentTools, type AgentDeps } from "./tools";

/** Offers iKataster's WebMCP tools to the browser's AI agent while the map page is open. */
export function useAgentTools(gurs: GursClient, cart: CartStore, open: NonNullable<AgentDeps["open"]>) {
  const values = useContext(ValuesContext) ?? valuesInstance();
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => registerAgentTools(createAgentTools({
    gurs, cart, values: (ko) => values.get(ko), open: (...a) => openRef.current(...a),
  })), [gurs, cart, values]);
}
