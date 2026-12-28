import { beforeEach, describe, expect, it } from "vitest";

import { useAppStore } from "./useAppStore";

describe("useAppStore", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("drops corrupted AI explain cache entries instead of throwing", () => {
    localStorage.setItem("lightningarena.ai.explain.submission-1", "{not json");

    const cached = useAppStore.getState().getCachedExplain("submission-1");

    expect(cached).toBeNull();
    expect(localStorage.getItem("lightningarena.ai.explain.submission-1")).toBeNull();
  });
});
