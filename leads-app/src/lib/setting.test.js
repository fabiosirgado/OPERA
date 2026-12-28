import { describe, expect, it } from "vitest";
import { makeSetting } from "./setting.js";
import { SOURCES } from "./format.js";

describe("origens das leads por cliente", () => {
  const s = makeSetting([], [{ id: "a", lead_sources: ["Meta", "Parceiro"] }, { id: "b", lead_sources: [] }, { id: "c" }]);
  it("usa a lista do cliente quando existe", () => {
    expect(s.sources("a")).toEqual(["Meta", "Parceiro"]);
    expect(s.ownSources("a")).toEqual(["Meta", "Parceiro"]);
  });
  it("sem lista própria usa a de sempre", () => {
    for (const c of ["b", "c", "x"]) { expect(s.sources(c)).toBe(SOURCES); expect(s.ownSources(c)).toBeNull(); }
  });
});
