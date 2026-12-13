import { describe, expect, it } from "vitest";
import { dropEvent } from "./report";

const ev = (...files: string[]) => ({ exception: { values: [{ stacktrace: { frames: files.map((filename) => ({ filename })) } }] } });

describe("error reporting filter", () => {
  it("drops crashes from Deno-based headless crawlers (Obscura)", () => {
    expect(dropEvent(ev("ext:core/01_core.js", "<obscura:bootstrap>", "https://ikataster.si/assets/main.js"))).toBe(true);
  });
  it("keeps real app errors", () => {
    expect(dropEvent(ev("https://ikataster.si/assets/main.js"))).toBe(false);
    expect(dropEvent({})).toBe(false);
  });
});
