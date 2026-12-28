import { beforeEach, expect, test, vi } from "vitest";

import { clearAuthTokens, hasStoredAuth } from "./api";
import { migrateStorage } from "./storageMigration";

beforeEach(() => localStorage.clear());

test("moves same-origin drafts, settings and sessions without reviving a logged-out session", () => {
  localStorage.setItem("fastoj.draft.123.python", "my draft");
  localStorage.setItem("fastoj.locale", "zh");
  localStorage.setItem("fastoj.jwt", "previous");
  localStorage.setItem("fastoj.refresh", "refresh");
  localStorage.setItem("unrelated", "untouched");
  migrateStorage(localStorage);
  expect(localStorage.getItem("lightningarena.draft.123.python")).toBe("my draft");
  expect(localStorage.getItem("lightningarena.locale")).toBe("zh");
  expect(localStorage.getItem("lightningarena.jwt")).toBe("previous");
  expect(localStorage.getItem("lightningarena.refresh")).toBe("refresh");
  expect(localStorage.getItem("unrelated")).toBe("untouched");
  clearAuthTokens();
  migrateStorage(localStorage);
  expect(hasStoredAuth()).toBe(false);
});

test("keeps newer drafts and never pairs an old refresh token with a new login", () => {
  localStorage.setItem("fastoj.draft.123.python", "older draft");
  localStorage.setItem("lightningarena.draft.123.python", "newer draft");
  localStorage.setItem("fastoj.refresh", "old session");
  localStorage.setItem("lightningarena.jwt", "new session");
  migrateStorage(localStorage);
  expect(localStorage.getItem("lightningarena.draft.123.python")).toBe("newer draft");
  expect(localStorage.getItem("lightningarena.refresh")).toBeNull();
  expect(localStorage.getItem("fastoj.refresh")).toBeNull();
});

test("keeps the original draft if storage is full", () => {
  localStorage.setItem("fastoj.draft.123.python", "only copy");
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  migrateStorage(localStorage);
  write.mockRestore();
  expect(localStorage.getItem("fastoj.draft.123.python")).toBe("only copy");
});

test("a failed token copy cannot recreate a session after logout", () => {
  localStorage.setItem("fastoj.refresh", "old session");
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  migrateStorage(localStorage);
  write.mockRestore();
  clearAuthTokens();
  migrateStorage(localStorage);
  expect(hasStoredAuth()).toBe(false);
});
