import { describe, expect, it, vi } from "vitest";
import {
  clearFormDraft,
  containsSensitiveField,
  createInitialDraftState,
  DRAFT_STORAGE_KEY_PREFIX,
  DRAFT_STORAGE_VERSION,
  discardDraftState,
  readFormDraft,
  type DraftStorageAdapter,
  updateDraftState,
  writeFormDraft,
} from "../form-draft-storage";

function createMemoryStorage(initial: Record<string, string> = {}): DraftStorageAdapter & {
  data: Map<string, string>;
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
  removeItem: ReturnType<typeof vi.fn>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
}

function isNameDraft(value: unknown): value is { name: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof (value as { name: unknown }).name === "string"
  );
}

describe("form-draft-storage", () => {
  it("saves and restores drafts with a versioned key prefix and envelope", () => {
    const storage = createMemoryStorage();
    const ok = writeFormDraft("discipline:create", { name: "Constitutional Law" }, { storage });

    expect(ok).toBe(true);
    const expectedKey = `${DRAFT_STORAGE_KEY_PREFIX}discipline:create`;
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.data.has(expectedKey)).toBe(true);

    const parsed = JSON.parse(storage.data.get(expectedKey) ?? "{}");
    expect(parsed).toEqual({
      version: DRAFT_STORAGE_VERSION,
      data: { name: "Constitutional Law" },
    });

    const restored = readFormDraft("discipline:create", {
      storage,
      validate: isNameDraft,
    });
    expect(restored).toEqual({ name: "Constitutional Law" });
  });

  it("isolates drafts between distinct keys", () => {
    const storage = createMemoryStorage();
    writeFormDraft("discipline:create", { name: "New Discipline" }, { storage });
    writeFormDraft("discipline:rename:disc-1", { name: "Renamed One" }, { storage });
    writeFormDraft("discipline:rename:disc-2", { name: "Renamed Two" }, { storage });

    expect(readFormDraft("discipline:create", { storage, validate: isNameDraft })).toEqual({
      name: "New Discipline",
    });
    expect(readFormDraft("discipline:rename:disc-1", { storage, validate: isNameDraft })).toEqual({
      name: "Renamed One",
    });
    expect(readFormDraft("discipline:rename:disc-2", { storage, validate: isNameDraft })).toEqual({
      name: "Renamed Two",
    });

    clearFormDraft("discipline:rename:disc-1", { storage });
    expect(readFormDraft("discipline:rename:disc-1", { storage, validate: isNameDraft })).toBeNull();
    expect(readFormDraft("discipline:create", { storage, validate: isNameDraft })).toEqual({
      name: "New Discipline",
    });
    expect(readFormDraft("discipline:rename:disc-2", { storage, validate: isNameDraft })).toEqual({
      name: "Renamed Two",
    });
  });

  it("rejects sensitive fields at top-level and nested objects without calling setItem", () => {
    const storage = createMemoryStorage();

    expect(containsSensitiveField({ name: "Valid" })).toBe(false);
    expect(containsSensitiveField({ apiKey: "abc" })).toBe(true);
    expect(containsSensitiveField({ api_key: "abc" })).toBe(true);
    expect(containsSensitiveField({ nested: { accessToken: "xyz" } })).toBe(true);
    expect(containsSensitiveField([{ password: "secret" }])).toBe(true);
    expect(containsSensitiveField({ Authorization: "Bearer ..." })).toBe(true);
    expect(containsSensitiveField({ sessionId: "123" })).toBe(true);

    expect(writeFormDraft("auth:form", { apiKey: "sk-123" }, { storage })).toBe(false);
    expect(writeFormDraft("auth:form", { profile: { refresh_token: "rt-123" } }, { storage })).toBe(
      false,
    );
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("handles null storage gracefully", () => {
    expect(writeFormDraft("discipline:create", { name: "Test" }, { storage: null })).toBe(false);
    expect(readFormDraft("discipline:create", { storage: null, validate: isNameDraft })).toBeNull();
    expect(() => clearFormDraft("discipline:create", { storage: null })).not.toThrow();
  });

  it("handles QuotaExceededError and arbitrary storage errors without throwing", () => {
    const throwingStorage: DraftStorageAdapter = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(() => {
        const error = new Error("Quota exceeded");
        error.name = "QuotaExceededError";
        throw error;
      }),
      removeItem: vi.fn(() => {
        throw new Error("Storage disabled");
      }),
    };

    expect(writeFormDraft("discipline:create", { name: "Big" }, { storage: throwingStorage })).toBe(
      false,
    );
    expect(
      readFormDraft("discipline:create", { storage: throwingStorage, validate: isNameDraft }),
    ).toBeNull();
    expect(() => clearFormDraft("discipline:create", { storage: throwingStorage })).not.toThrow();
  });

  it("clears corrupt JSON, ignores version mismatches, and rejects invalid shapes", () => {
    const corruptKey = `${DRAFT_STORAGE_KEY_PREFIX}corrupt`;
    const mismatchKey = `${DRAFT_STORAGE_KEY_PREFIX}mismatch`;
    const invalidKey = `${DRAFT_STORAGE_KEY_PREFIX}invalid`;
    const storage = createMemoryStorage({
      [corruptKey]: "{not-valid-json",
      [mismatchKey]: JSON.stringify({ version: DRAFT_STORAGE_VERSION + 1, data: { name: "Old" } }),
      [invalidKey]: JSON.stringify({ version: DRAFT_STORAGE_VERSION, data: { name: 42 } }),
    });

    expect(readFormDraft("corrupt", { storage, validate: isNameDraft })).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledWith(corruptKey);

    expect(readFormDraft("mismatch", { storage, validate: isNameDraft })).toBeNull();
    expect(readFormDraft("invalid", { storage, validate: isNameDraft })).toBeNull();
  });

  it("manages draft lifecycle transitions: restore, unchanged update, cancel/error preservation, and discard", () => {
    const storage = createMemoryStorage();
    const initial = { name: "Original" };
    const isEqual = (a: { name: string }, b: { name: string }) => a.name === b.name;

    // Fresh open with no draft
    const fresh = createInitialDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      validate: isNameDraft,
      isEqual,
      storage,
    });
    expect(fresh).toEqual({ value: initial, isDraftRestored: false });

    // Edit draft (persists across cancel / failed submit)
    const edited = updateDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      nextValue: { name: "Edited Draft" },
      currentIsRestored: fresh.isDraftRestored,
      isEqual,
      storage,
    });
    expect(edited).toEqual({ value: { name: "Edited Draft" }, isDraftRestored: false });

    // Reopen restores draft with banner flag
    const reopened = createInitialDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      validate: isNameDraft,
      isEqual,
      storage,
    });
    expect(reopened).toEqual({ value: { name: "Edited Draft" }, isDraftRestored: true });

    // Reverting to initial value clears storage so reopen does not show restored banner
    const reverted = updateDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      nextValue: initial,
      currentIsRestored: reopened.isDraftRestored,
      isEqual,
      storage,
    });
    expect(reverted).toEqual({ value: initial, isDraftRestored: false });
    expect(readFormDraft("discipline:rename:1", { storage, validate: isNameDraft })).toBeNull();

    // Persist again and explicitly discard
    updateDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      nextValue: { name: "To Discard" },
      currentIsRestored: false,
      isEqual,
      storage,
    });
    const discarded = discardDraftState({
      draftKey: "discipline:rename:1",
      initialValue: initial,
      storage,
    });
    expect(discarded).toEqual({ value: initial, isDraftRestored: false });
    expect(readFormDraft("discipline:rename:1", { storage, validate: isNameDraft })).toBeNull();
  });
});
