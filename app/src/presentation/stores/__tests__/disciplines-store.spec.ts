import { describe, expect, it, vi } from "vitest";
import {
  DisciplineDto,
  DisciplineUseCases,
} from "../../../application/knowledge";
import { ApplicationError } from "../../../application/shared/application-error";
import { KnowledgeDomainError } from "../../../domain/knowledge";
import {
  mapDisciplineErrorToKey,
  validateDisciplineName,
} from "../discipline-errors";
import { createDisciplinesStore } from "../disciplines-store";

function createSampleDto(overrides: Partial<DisciplineDto> = {}): DisciplineDto {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Direito Constitucional",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
    ...overrides,
  };
}

function createMockUseCases(
  overrides: Partial<DisciplineUseCases> = {},
): DisciplineUseCases {
  return {
    create: vi.fn(async (input) => createSampleDto({ name: input.name.trim() })),
    rename: vi.fn(async (input) =>
      createSampleDto({ id: input.disciplineId, name: input.name.trim() }),
    ),
    trash: vi.fn(async (input) =>
      createSampleDto({
        id: input.disciplineId,
        status: "trashed",
        trashedAt: "2026-12-24T12:00:00.000Z",
        trashBatchId: "00000000-0000-4000-8000-000000000099",
      }),
    ),
    restore: vi.fn(async (input) =>
      createSampleDto({ id: input.disciplineId, status: "active" }),
    ),
    list: vi.fn(async () => [createSampleDto()]),
    ...overrides,
  };
}

describe("validateDisciplineName", () => {
  it("returns EMPTY_NODE_NAME key for empty or whitespace-only strings", () => {
    expect(validateDisciplineName("")).toBe("errors.EMPTY_NODE_NAME");
    expect(validateDisciplineName("   \t  ")).toBe("errors.EMPTY_NODE_NAME");
  });

  it("returns null for non-empty names", () => {
    expect(validateDisciplineName("Álgebra Linear")).toBeNull();
  });
});

describe("mapDisciplineErrorToKey", () => {
  it("maps known domain and application error codes", () => {
    expect(
      mapDisciplineErrorToKey(
        new KnowledgeDomainError("EMPTY_NODE_NAME", "empty"),
      ),
    ).toBe("errors.EMPTY_NODE_NAME");
    expect(
      mapDisciplineErrorToKey(
        new KnowledgeDomainError("DUPLICATE_DISCIPLINE_NAME", "dup"),
      ),
    ).toBe("errors.DUPLICATE_DISCIPLINE_NAME");
    expect(
      mapDisciplineErrorToKey(
        new ApplicationError("DISCIPLINE_NOT_FOUND", "missing"),
      ),
    ).toBe("errors.DISCIPLINE_NOT_FOUND");
    expect(
      mapDisciplineErrorToKey(
        new KnowledgeDomainError("DISCIPLINE_NOT_ACTIVE", "inactive"),
      ),
    ).toBe("errors.DISCIPLINE_NOT_ACTIVE");
    expect(
      mapDisciplineErrorToKey(
        new KnowledgeDomainError("DISCIPLINE_NOT_TRASHED", "active"),
      ),
    ).toBe("errors.DISCIPLINE_NOT_TRASHED");
    expect(
      mapDisciplineErrorToKey(
        new KnowledgeDomainError("INVALID_LIFECYCLE_TRANSITION", "bad"),
      ),
    ).toBe("errors.INVALID_LIFECYCLE_TRANSITION");
  });

  it("falls back to GENERIC for unknown errors", () => {
    expect(mapDisciplineErrorToKey(new Error("boom"))).toBe("errors.GENERIC");
    expect(mapDisciplineErrorToKey("unexpected")).toBe("errors.GENERIC");
    expect(mapDisciplineErrorToKey({ code: "UNKNOWN_CODE" })).toBe(
      "errors.GENERIC",
    );
  });
});

describe("createDisciplinesStore", () => {
  it("loads disciplines and auto-selects the first item", async () => {
    const first = createSampleDto({ id: "id-1", name: "Física" });
    const second = createSampleDto({ id: "id-2", name: "Química" });
    const useCases = createMockUseCases({
      list: vi.fn(async () => [first, second]),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines();

    const state = store.getState();
    expect(useCases.list).toHaveBeenCalledWith({ status: "active" });
    expect(state.items).toEqual([first, second]);
    expect(state.selectedId).toBe("id-1");
    expect(state.isLoading).toBe(false);
    expect(state.bannerError).toBeNull();
  });

  it("switches filter and reloads the corresponding lifecycle list", async () => {
    const trashed = createSampleDto({
      id: "id-trashed",
      name: "História",
      status: "trashed",
      trashedAt: "2026-12-20T10:00:00.000Z",
      trashBatchId: "batch-1",
    });
    const useCases = createMockUseCases({
      list: vi.fn(async (input) =>
        input?.status === "trashed" ? [trashed] : [],
      ),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");

    expect(useCases.list).toHaveBeenCalledWith({ status: "trashed" });
    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().items).toEqual([trashed]);
    expect(store.getState().selectedId).toBe("id-trashed");
  });

  it("rejects empty name locally without invoking create use case", async () => {
    const useCases = createMockUseCases();
    const store = createDisciplinesStore(useCases);

    const ok = await store.getState().createDiscipline("   ");

    expect(ok).toBe(false);
    expect(useCases.create).not.toHaveBeenCalled();
    expect(store.getState().fieldError).toBe("errors.EMPTY_NODE_NAME");
  });

  it("maps duplicate name error on create to fieldError", async () => {
    const useCases = createMockUseCases({
      create: vi.fn(async () => {
        throw new KnowledgeDomainError(
          "DUPLICATE_DISCIPLINE_NAME",
          "Duplicate name",
        );
      }),
    });

    const store = createDisciplinesStore(useCases);
    const ok = await store.getState().createDiscipline("Direito");

    expect(ok).toBe(false);
    expect(store.getState().fieldError).toBe(
      "errors.DUPLICATE_DISCIPLINE_NAME",
    );
    expect(store.getState().bannerError).toBeNull();
  });

  it("creates a discipline and selects it in the active list", async () => {
    const created = createSampleDto({ id: "id-new", name: "Cálculo II" });
    const useCases = createMockUseCases({
      create: vi.fn(async () => created),
      list: vi.fn(async () => [createSampleDto(), created]),
    });

    const store = createDisciplinesStore(useCases);
    const ok = await store.getState().createDiscipline("Cálculo II");

    expect(ok).toBe(true);
    expect(store.getState().selectedId).toBe("id-new");
    expect(store.getState().items).toHaveLength(2);
  });

  it("renames a discipline and keeps it selected", async () => {
    const renamed = createSampleDto({ id: "id-1", name: "Biologia Celular" });
    const useCases = createMockUseCases({
      rename: vi.fn(async () => renamed),
      list: vi.fn(async () => [renamed]),
    });

    const store = createDisciplinesStore(useCases);
    const ok = await store
      .getState()
      .renameDiscipline("id-1", "Biologia Celular");

    expect(ok).toBe(true);
    expect(useCases.rename).toHaveBeenCalledWith({
      disciplineId: "id-1",
      name: "Biologia Celular",
    });
    expect(store.getState().selectedId).toBe("id-1");
  });

  it("trashes and restores a discipline and reloads the current filter", async () => {
    const useCases = createMockUseCases({
      list: vi.fn(async () => []),
    });

    const store = createDisciplinesStore(useCases);
    const trashedOk = await store.getState().trashDiscipline("id-1");
    expect(trashedOk).toBe(true);
    expect(useCases.trash).toHaveBeenCalledWith({ disciplineId: "id-1" });

    const restoredOk = await store.getState().restoreDiscipline("id-1");
    expect(restoredOk).toBe(true);
    expect(useCases.restore).toHaveBeenCalledWith({ disciplineId: "id-1" });
  });

  it("sets bannerError when load fails and clears errors on request", async () => {
    const useCases = createMockUseCases({
      list: vi.fn(async () => {
        throw new Error("storage offline");
      }),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines();

    expect(store.getState().bannerError).toBe("errors.GENERIC");
    store.getState().clearErrors();
    expect(store.getState().bannerError).toBeNull();
    expect(store.getState().fieldError).toBeNull();
  });

  it("toggles theme between light and dark", () => {
    const store = createDisciplinesStore(createMockUseCases());
    expect(store.getState().theme).toBe("light");
    store.getState().toggleTheme();
    expect(store.getState().theme).toBe("dark");
    store.getState().toggleTheme();
    expect(store.getState().theme).toBe("light");
  });
});
