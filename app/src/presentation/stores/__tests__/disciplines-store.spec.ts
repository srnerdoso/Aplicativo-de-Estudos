import { afterEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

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

  it("clears items immediately when setFilter fails so stale items do not leak", async () => {
    const active = createSampleDto({ id: "id-active", name: "Física" });
    const listMock = vi.fn(async (input?: { readonly status?: string }) => {
      if (input?.status === "trashed") {
        throw new Error("failed to load trash");
      }
      return [active];
    });
    const store = createDisciplinesStore(createMockUseCases({ list: listMock }));

    await store.getState().loadDisciplines("active");
    expect(store.getState().items).toEqual([active]);

    await store.getState().setFilter("trashed");
    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().items).toEqual([]);
    expect(store.getState().selectedId).toBeNull();
    expect(store.getState().bannerError).toBe("errors.GENERIC");
    expect(store.getState().isLoading).toBe(false);
  });

  it("discards out-of-order loadDisciplines responses on rapid tab switching", async () => {
    let resolveActive!: (items: readonly DisciplineDto[]) => void;
    let resolveTrashed!: (items: readonly DisciplineDto[]) => void;
    const activeItem = createSampleDto({ id: "id-active", name: "Ativa" });
    const trashedItem = createSampleDto({
      id: "id-trashed",
      name: "Na lixeira",
      status: "trashed",
      trashedAt: "2026-12-20T10:00:00.000Z",
      trashBatchId: "batch-1",
    });

    const listMock = vi.fn(
      (input?: { readonly status?: string }) =>
        new Promise<readonly DisciplineDto[]>((resolve) => {
          if (input?.status === "active") {
            resolveActive = resolve;
          } else {
            resolveTrashed = resolve;
          }
        }),
    );

    const store = createDisciplinesStore(createMockUseCases({ list: listMock }));
    const activePromise = store.getState().setFilter("active");
    const trashedPromise = store.getState().setFilter("trashed");

    resolveTrashed([trashedItem]);
    await trashedPromise;

    resolveActive([activeItem]);
    await activePromise;

    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().items).toEqual([trashedItem]);
    expect(store.getState().selectedId).toBe("id-trashed");
    expect(store.getState().isLoading).toBe(false);
  });

  it("switches to active filter when creating a discipline from trashed view", async () => {
    const created = createSampleDto({ id: "id-new", name: "Cálculo II" });
    const store = createDisciplinesStore(
      createMockUseCases({
        create: vi.fn(async () => created),
        list: vi.fn(async (input) =>
          input?.status === "active" ? [created] : [],
        ),
      }),
    );

    await store.getState().setFilter("trashed");
    const ok = await store.getState().createDiscipline("Cálculo II");

    expect(ok).toBe(true);
    expect(store.getState().filter).toBe("active");
    expect(store.getState().items).toEqual([created]);
    expect(store.getState().selectedId).toBe("id-new");
  });

  it("trashes and restores a discipline and updates selectedId fallback", async () => {
    const first = createSampleDto({ id: "id-1", name: "Física" });
    const second = createSampleDto({ id: "id-2", name: "Química" });
    let activeList: DisciplineDto[] = [first, second];
    const useCases = createMockUseCases({
      trash: vi.fn(async (input) => {
        activeList = activeList.filter((item) => item.id !== input.disciplineId);
        return createSampleDto({ id: input.disciplineId, status: "trashed" });
      }),
      restore: vi.fn(async (input) => {
        activeList = [];
        return createSampleDto({ id: input.disciplineId, status: "active" });
      }),
      list: vi.fn(async () => activeList),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines("active");
    expect(store.getState().selectedId).toBe("id-1");

    const trashedOk = await store.getState().trashDiscipline("id-1");
    expect(trashedOk).toBe(true);
    expect(useCases.trash).toHaveBeenCalledWith({ disciplineId: "id-1" });
    expect(store.getState().selectedId).toBe("id-2");

    const restoredOk = await store.getState().restoreDiscipline("id-1");
    expect(restoredOk).toBe(true);
    expect(useCases.restore).toHaveBeenCalledWith({ disciplineId: "id-1" });
    expect(store.getState().selectedId).toBeNull();
  });

  it("maps error paths for rename, trash, and restore", async () => {
    const useCases = createMockUseCases({
      rename: vi.fn(async () => {
        throw new ApplicationError("DISCIPLINE_NOT_FOUND", "missing");
      }),
      trash: vi.fn(async () => {
        throw new KnowledgeDomainError("DISCIPLINE_NOT_ACTIVE", "inactive");
      }),
      restore: vi.fn(async () => {
        throw new KnowledgeDomainError("DISCIPLINE_NOT_TRASHED", "active");
      }),
    });

    const store = createDisciplinesStore(useCases);

    expect(await store.getState().renameDiscipline("id-1", "Novo")).toBe(false);
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_FOUND");

    expect(await store.getState().trashDiscipline("id-1")).toBe(false);
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");

    expect(await store.getState().restoreDiscipline("id-1")).toBe(false);
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_TRASHED");
  });

  it("sets bannerError when load fails and clears field and banner errors independently", async () => {
    const useCases = createMockUseCases({
      list: vi.fn(async () => {
        throw new Error("storage offline");
      }),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines();
    await store.getState().createDiscipline("   ");

    expect(store.getState().bannerError).toBe("errors.GENERIC");
    expect(store.getState().fieldError).toBe("errors.EMPTY_NODE_NAME");

    store.getState().clearFieldError();
    expect(store.getState().fieldError).toBeNull();
    expect(store.getState().bannerError).toBe("errors.GENERIC");

    store.getState().clearBannerError();
    expect(store.getState().bannerError).toBeNull();
  });

  it("toggles theme between light and dark", () => {
    const store = createDisciplinesStore(createMockUseCases());
    expect(store.getState().theme).toBe("light");
    store.getState().toggleTheme();
    expect(store.getState().theme).toBe("dark");
    store.getState().toggleTheme();
    expect(store.getState().theme).toBe("light");
  });

  it("defaults sidebarCollapsed to false, toggles it, and sets it explicitly", () => {
    const store = createDisciplinesStore(createMockUseCases());
    expect(store.getState().sidebarCollapsed).toBe(false);

    store.getState().toggleSidebar();
    expect(store.getState().sidebarCollapsed).toBe(true);

    store.getState().toggleSidebar();
    expect(store.getState().sidebarCollapsed).toBe(false);

    store.getState().setSidebarCollapsed(true);
    expect(store.getState().sidebarCollapsed).toBe(true);

    store.getState().setSidebarCollapsed(false);
    expect(store.getState().sidebarCollapsed).toBe(false);
  });

  it("initializes sidebarCollapsed to true when viewport matches collapse media query", () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.stubGlobal("window", { matchMedia });

    const store = createDisciplinesStore(createMockUseCases());

    expect(matchMedia).toHaveBeenCalledWith("(max-width: 1023px)");
    expect(store.getState().sidebarCollapsed).toBe(true);
  });

  it("initializes sidebarCollapsed to false when viewport does not match collapse media query", () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: false });
    vi.stubGlobal("window", { matchMedia });

    const store = createDisciplinesStore(createMockUseCases());

    expect(matchMedia).toHaveBeenCalledWith("(max-width: 1023px)");
    expect(store.getState().sidebarCollapsed).toBe(false);
  });

  it("safely defaults sidebarCollapsed to false when window or matchMedia is unavailable", () => {
    vi.stubGlobal("window", undefined);
    const storeWithoutWindow = createDisciplinesStore(createMockUseCases());
    expect(storeWithoutWindow.getState().sidebarCollapsed).toBe(false);

    vi.stubGlobal("window", {});
    const storeWithoutMatchMedia = createDisciplinesStore(createMockUseCases());
    expect(storeWithoutMatchMedia.getState().sidebarCollapsed).toBe(false);
  });
});
