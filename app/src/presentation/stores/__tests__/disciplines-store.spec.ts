import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DisciplineDto,
  DisciplineUseCases,
} from "../../../application/knowledge";
import { ApplicationError } from "../../../application/shared/application-error";
import { KnowledgeDomainError } from "../../../domain/knowledge";
import {
  DRAFT_STORAGE_KEY_PREFIX,
  DraftStorageAdapter,
} from "../../lib/form-draft-storage";
import {
  mapDisciplineErrorToKey,
  validateDisciplineName,
} from "../discipline-errors";
import {
  createDisciplinesStore,
  DISCIPLINE_CREATE_DRAFT_KEY,
  getDisciplineRenameDraftKey,
} from "../disciplines-store";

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

function createMemoryLocalStorage(): DraftStorageAdapter & {
  readonly store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function draftStorageKey(draftKey: string): string {
  return `${DRAFT_STORAGE_KEY_PREFIX}${draftKey}`;
}

describe("validateDisciplineName", () => {
  it("returns EMPTY_NODE_NAME key for empty or whitespace-only strings", () => {
    expect(validateDisciplineName("")).toBe("errors.EMPTY_NODE_NAME");
    expect(validateDisciplineName("   ")).toBe("errors.EMPTY_NODE_NAME");
  });

  it("rejects control and invisible characters before trimming and enforces max length of 120 characters", () => {
    expect(validateDisciplineName("   \t  ")).toBe("errors.INVALID_NODE_NAME");
    expect(validateDisciplineName("Direito\nPenal")).toBe(
      "errors.INVALID_NODE_NAME",
    );
    expect(validateDisciplineName("Direito\u200BPenal")).toBe(
      "errors.INVALID_NODE_NAME",
    );
    expect(validateDisciplineName("\u2800")).toBe("errors.INVALID_NODE_NAME");

    const nfdExact120 = "e\u0301".repeat(120);
    expect(validateDisciplineName(nfdExact120)).toBeNull();
    expect(validateDisciplineName("a".repeat(120))).toBeNull();
    expect(validateDisciplineName("a".repeat(121))).toBe(
      "errors.NODE_NAME_TOO_LONG",
    );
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

  it("maps INVALID_NODE_NAME and NODE_NAME_TOO_LONG to their translation keys", () => {
    expect(
      mapDisciplineErrorToKey({ code: "INVALID_NODE_NAME" }),
    ).toBe("errors.INVALID_NODE_NAME");
    expect(
      mapDisciplineErrorToKey({ code: "NODE_NAME_TOO_LONG" }),
    ).toBe("errors.NODE_NAME_TOO_LONG");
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
    expect(state.loadError).toBeNull();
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

  it("routes INVALID_NODE_NAME and NODE_NAME_TOO_LONG from create and rename use cases to fieldError", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY), "draft-c");
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-1")),
      "draft-r",
    );

    const useCases = createMockUseCases({
      create: vi
        .fn()
        .mockRejectedValueOnce({ code: "INVALID_NODE_NAME" })
        .mockRejectedValueOnce({ code: "NODE_NAME_TOO_LONG" }),
      rename: vi
        .fn()
        .mockRejectedValueOnce({ code: "INVALID_NODE_NAME" })
        .mockRejectedValueOnce({ code: "NODE_NAME_TOO_LONG" }),
    });

    const store = createDisciplinesStore(useCases);

    expect(await store.getState().createDiscipline("Valid")).toBe(false);
    expect(store.getState().fieldError).toBe("errors.INVALID_NODE_NAME");
    expect(store.getState().bannerError).toBeNull();
    expect(localStorage.getItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY))).toBe(
      "draft-c",
    );

    expect(await store.getState().createDiscipline("Valid")).toBe(false);
    expect(store.getState().fieldError).toBe("errors.NODE_NAME_TOO_LONG");
    expect(store.getState().bannerError).toBeNull();

    expect(await store.getState().renameDiscipline("id-1", "Valid")).toBe(false);
    expect(store.getState().fieldError).toBe("errors.INVALID_NODE_NAME");
    expect(store.getState().bannerError).toBeNull();
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBe("draft-r");

    expect(await store.getState().renameDiscipline("id-1", "Valid")).toBe(false);
    expect(store.getState().fieldError).toBe("errors.NODE_NAME_TOO_LONG");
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
    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().bannerError).toBeNull();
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

  it("separates loadError, bannerError, and fieldError and clears them independently", async () => {
    const useCases = createMockUseCases({
      list: vi.fn(async () => {
        throw new Error("storage offline");
      }),
      trash: vi.fn(async () => {
        throw new KnowledgeDomainError("DISCIPLINE_NOT_ACTIVE", "inactive");
      }),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines();
    await store.getState().trashDiscipline("id-1");
    await store.getState().createDiscipline("   ");

    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");
    expect(store.getState().fieldError).toBe("errors.EMPTY_NODE_NAME");

    store.getState().clearErrors();
    expect(store.getState().bannerError).toBeNull();
    expect(store.getState().fieldError).toBeNull();
    expect(store.getState().loadError).toBe("errors.GENERIC");

    await store.getState().trashDiscipline("id-1");
    await store.getState().createDiscipline("   ");

    store.getState().clearFieldError();
    expect(store.getState().fieldError).toBeNull();
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");
    expect(store.getState().loadError).toBe("errors.GENERIC");

    store.getState().clearBannerError();
    expect(store.getState().bannerError).toBeNull();
    expect(store.getState().loadError).toBe("errors.GENERIC");

    store.getState().clearLoadError();
    expect(store.getState().loadError).toBeNull();
  });

  it("clears loadError on retry load and clears stale reload banner on successful reload", async () => {
    const item = createSampleDto({ id: "id-1", name: "Física" });
    const listMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([item])
      .mockRejectedValueOnce(new Error("reload failed"))
      .mockResolvedValueOnce([item])
      .mockResolvedValueOnce([item]);
    const useCases = createMockUseCases({
      list: listMock,
      trash: vi
        .fn()
        .mockResolvedValueOnce(createSampleDto({ status: "trashed" }))
        .mockRejectedValueOnce(
          new KnowledgeDomainError("DISCIPLINE_NOT_ACTIVE", "inactive"),
        ),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().loadDisciplines();
    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().bannerError).toBeNull();

    await store.getState().loadDisciplines();
    expect(store.getState().loadError).toBeNull();
    expect(store.getState().items).toEqual([item]);

    await store.getState().trashDiscipline("id-1");
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");

    await store.getState().loadDisciplines();
    expect(store.getState().bannerError).toBeNull();

    await store.getState().trashDiscipline("id-1");
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");

    await store.getState().loadDisciplines();
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");
  });

  it("returns true, clears create draft, and sets reload bannerError when list fails after create", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY), "draft-c");

    const useCases = createMockUseCases({
      list: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(
          new KnowledgeDomainError("DUPLICATE_DISCIPLINE_NAME", "dup"),
        ),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");

    const ok = await store.getState().createDiscipline("Nova Disciplina");

    expect(ok).toBe(true);
    expect(store.getState().isSubmitting).toBe(false);
    expect(store.getState().filter).toBe("trashed");
    expect(localStorage.getItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY))).toBeNull();
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
    expect(store.getState().fieldError).toBeNull();
    expect(store.getState().loadError).toBeNull();
  });

  it("returns true, clears rename draft, and sets reload bannerError when list fails after rename", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-1")),
      "draft-r",
    );

    const useCases = createMockUseCases({
      list: vi.fn().mockRejectedValueOnce(new Error("reload failed")),
    });

    const store = createDisciplinesStore(useCases);
    const ok = await store.getState().renameDiscipline("id-1", "Novo Nome");

    expect(ok).toBe(true);
    expect(store.getState().isSubmitting).toBe(false);
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBeNull();
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
    expect(store.getState().fieldError).toBeNull();
    expect(store.getState().loadError).toBeNull();
  });

  it("returns true, clears orphan rename draft, and sets reload bannerError when list fails after trash", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-1")),
      "draft-r",
    );

    const useCases = createMockUseCases({
      list: vi.fn().mockRejectedValueOnce(new Error("reload failed")),
    });

    const store = createDisciplinesStore(useCases);
    const ok = await store.getState().trashDiscipline("id-1");

    expect(ok).toBe(true);
    expect(store.getState().isSubmitting).toBe(false);
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBeNull();
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
    expect(store.getState().loadError).toBeNull();
  });

  it("returns true, stays on trashed filter, and sets reload bannerError when list fails after restore", async () => {
    const useCases = createMockUseCases({
      list: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error("reload failed")),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");

    const ok = await store.getState().restoreDiscipline("id-1");

    expect(ok).toBe(true);
    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().isSubmitting).toBe(false);
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
    expect(store.getState().loadError).toBeNull();
  });

  it("preserves drafts and returns false when create, rename, or trash mutation itself fails", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY), "draft-c");
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-1")),
      "draft-r",
    );

    const useCases = createMockUseCases({
      create: vi.fn(async () => {
        throw new Error("create failed");
      }),
      rename: vi.fn(async () => {
        throw new Error("rename failed");
      }),
      trash: vi.fn(async () => {
        throw new Error("trash failed");
      }),
    });

    const store = createDisciplinesStore(useCases);

    expect(await store.getState().createDiscipline("Nova")).toBe(false);
    expect(localStorage.getItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY))).toBe(
      "draft-c",
    );

    expect(await store.getState().renameDiscipline("id-1", "Novo")).toBe(false);
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBe("draft-r");

    expect(await store.getState().trashDiscipline("id-1")).toBe(false);
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBe("draft-r");
  });

  it("ignores stale post-commit list rejection when a newer load supersedes it", async () => {
    let rejectPostCommitList!: (reason?: unknown) => void;
    const freshItem = createSampleDto({ id: "id-fresh", name: "Nova" });
    const listMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<readonly DisciplineDto[]>((_resolve, reject) => {
            rejectPostCommitList = reject;
          }),
      )
      .mockResolvedValueOnce([freshItem]);

    const store = createDisciplinesStore(createMockUseCases({ list: listMock }));
    const trashPromise = store.getState().trashDiscipline("id-1");

    await Promise.resolve();
    await store.getState().loadDisciplines("active");

    rejectPostCommitList(new Error("stale failure"));
    const ok = await trashPromise;

    expect(ok).toBe(true);
    expect(store.getState().bannerError).toBeNull();
    expect(store.getState().isSubmitting).toBe(false);
    expect(store.getState().items).toEqual([freshItem]);
  });

  it("removes orphan rename draft for the trashed discipline without removing other drafts", async () => {
    const localStorage = createMemoryLocalStorage();
    vi.stubGlobal("window", { localStorage });
    localStorage.setItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY), "draft-c");
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-1")),
      "draft-1",
    );
    localStorage.setItem(
      draftStorageKey(getDisciplineRenameDraftKey("id-2")),
      "draft-2",
    );

    const store = createDisciplinesStore(createMockUseCases());
    const ok = await store.getState().trashDiscipline("id-1");

    expect(ok).toBe(true);
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-1"))),
    ).toBeNull();
    expect(
      localStorage.getItem(draftStorageKey(getDisciplineRenameDraftKey("id-2"))),
    ).toBe("draft-2");
    expect(localStorage.getItem(draftStorageKey(DISCIPLINE_CREATE_DRAFT_KEY))).toBe(
      "draft-c",
    );
  });

  it("ignores concurrent double-submit calls for create, rename, trash, and restore while submitting", async () => {
    let resolveCreate!: (dto: DisciplineDto) => void;
    let resolveRename!: (dto: DisciplineDto) => void;
    let resolveTrash!: (dto: DisciplineDto) => void;
    let resolveRestore!: (dto: DisciplineDto) => void;

    const createMock = vi.fn(
      () =>
        new Promise<DisciplineDto>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const renameMock = vi.fn(
      () =>
        new Promise<DisciplineDto>((resolve) => {
          resolveRename = resolve;
        }),
    );
    const trashMock = vi.fn(
      () =>
        new Promise<DisciplineDto>((resolve) => {
          resolveTrash = resolve;
        }),
    );
    const restoreMock = vi.fn(
      () =>
        new Promise<DisciplineDto>((resolve) => {
          resolveRestore = resolve;
        }),
    );

    const store = createDisciplinesStore(
      createMockUseCases({
        create: createMock,
        rename: renameMock,
        trash: trashMock,
        restore: restoreMock,
      }),
    );

    const firstCreate = store.getState().createDiscipline("Matemática");
    expect(await store.getState().createDiscipline("   ")).toBe(false);
    expect(await store.getState().createDiscipline("Física")).toBe(false);
    expect(store.getState().fieldError).toBeNull();
    expect(createMock).toHaveBeenCalledTimes(1);
    resolveCreate(createSampleDto({ id: "id-1", name: "Matemática" }));
    expect(await firstCreate).toBe(true);

    const firstRename = store.getState().renameDiscipline("id-1", "Novo");
    expect(await store.getState().renameDiscipline("id-1", "   ")).toBe(false);
    expect(await store.getState().renameDiscipline("id-1", "Outro")).toBe(false);
    expect(store.getState().fieldError).toBeNull();
    expect(renameMock).toHaveBeenCalledTimes(1);
    resolveRename(createSampleDto({ id: "id-1", name: "Novo" }));
    expect(await firstRename).toBe(true);

    const firstTrash = store.getState().trashDiscipline("id-1");
    expect(await store.getState().trashDiscipline("id-1")).toBe(false);
    expect(trashMock).toHaveBeenCalledTimes(1);
    resolveTrash(createSampleDto({ id: "id-1", status: "trashed" }));
    expect(await firstTrash).toBe(true);

    const firstRestore = store.getState().restoreDiscipline("id-1");
    expect(await store.getState().restoreDiscipline("id-1")).toBe(false);
    expect(restoreMock).toHaveBeenCalledTimes(1);
    resolveRestore(createSampleDto({ id: "id-1", status: "active" }));
    expect(await firstRestore).toBe(true);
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

  it("sets restoreFeedback from restored DTO and keeps trashed filter after restore", async () => {
    const trashed = createSampleDto({
      id: "id-1",
      name: "História Antiga",
      status: "trashed",
      trashedAt: "2026-12-20T10:00:00.000Z",
      trashBatchId: "batch-1",
    });
    const restored = createSampleDto({
      id: "id-1",
      name: "História Antiga",
      status: "active",
    });
    const useCases = createMockUseCases({
      restore: vi.fn(async () => restored),
      list: vi
        .fn()
        .mockResolvedValueOnce([trashed])
        .mockResolvedValueOnce([]),
    });

    const store = createDisciplinesStore(useCases);
    expect(store.getState().restoreFeedback).toBeNull();

    await store.getState().setFilter("trashed");
    const ok = await store.getState().restoreDiscipline("id-1");

    expect(ok).toBe(true);
    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().restoreFeedback).toEqual({
      disciplineId: "id-1",
      disciplineName: "História Antiga",
    });
  });

  it("selects the next trashed item or null after restoring from trash", async () => {
    const first = createSampleDto({
      id: "id-1",
      name: "Física",
      status: "trashed",
      trashedAt: "2026-12-20T10:00:00.000Z",
    });
    const second = createSampleDto({
      id: "id-2",
      name: "Química",
      status: "trashed",
      trashedAt: "2026-12-21T10:00:00.000Z",
    });
    let trashedList: DisciplineDto[] = [first, second];
    const useCases = createMockUseCases({
      restore: vi.fn(async (input) => {
        const target = trashedList.find((item) => item.id === input.disciplineId)!;
        trashedList = trashedList.filter((item) => item.id !== input.disciplineId);
        return {
          ...target,
          status: "active" as const,
          trashedAt: null,
          trashBatchId: null,
        };
      }),
      list: vi.fn(async () => trashedList),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");
    expect(store.getState().selectedId).toBe("id-1");

    await store.getState().restoreDiscipline("id-1");
    expect(store.getState().selectedId).toBe("id-2");

    await store.getState().restoreDiscipline("id-2");
    expect(store.getState().selectedId).toBeNull();
  });

  it("preserves restoreFeedback and sets reload error when list fails after restore commits", async () => {
    const restored = createSampleDto({
      id: "id-1",
      name: "Geografia",
      status: "active",
    });
    const useCases = createMockUseCases({
      restore: vi.fn(async () => restored),
      list: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error("reload failed")),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");
    const ok = await store.getState().restoreDiscipline("id-1");

    expect(ok).toBe(true);
    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
    expect(store.getState().restoreFeedback).toEqual({
      disciplineId: "id-1",
      disciplineName: "Geografia",
    });
  });

  it("clears previous restoreFeedback and does not set new feedback when restore fails", async () => {
    const restored = createSampleDto({
      id: "id-1",
      name: "Filosofia",
      status: "active",
    });
    const useCases = createMockUseCases({
      restore: vi
        .fn()
        .mockResolvedValueOnce(restored)
        .mockRejectedValueOnce(
          new KnowledgeDomainError("DISCIPLINE_NOT_TRASHED", "active"),
        ),
      list: vi.fn(async () => []),
    });

    const store = createDisciplinesStore(useCases);
    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-1");
    expect(store.getState().restoreFeedback).toEqual({
      disciplineId: "id-1",
      disciplineName: "Filosofia",
    });

    const ok = await store.getState().restoreDiscipline("id-2");
    expect(ok).toBe(false);
    expect(store.getState().restoreFeedback).toBeNull();
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_TRASHED");
  });

  it("dismissRestoreFeedback clears restoreFeedback", async () => {
    const restored = createSampleDto({
      id: "id-1",
      name: "Sociologia",
      status: "active",
    });
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: vi.fn(async () => []),
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-1");
    expect(store.getState().restoreFeedback).not.toBeNull();

    store.getState().dismissRestoreFeedback();
    expect(store.getState().restoreFeedback).toBeNull();
  });

  it("clears restoreFeedback when manually switching filter to active", async () => {
    const restored = createSampleDto({
      id: "id-1",
      name: "Biologia",
      status: "active",
    });
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: vi.fn(async () => []),
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-1");
    expect(store.getState().restoreFeedback).not.toBeNull();

    await store.getState().setFilter("active");
    expect(store.getState().restoreFeedback).toBeNull();
  });

  it("clears restoreFeedback when createDiscipline commits and switches to active from trashed tab", async () => {
    const restored = createSampleDto({
      id: "id-1",
      name: "Biologia",
      status: "active",
    });
    const created = createSampleDto({
      id: "id-2",
      name: "Artes",
      status: "active",
    });
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        create: vi.fn(async () => created),
        list: vi.fn(async (input) =>
          input?.status === "active" ? [restored, created] : [],
        ),
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-1");
    expect(store.getState().restoreFeedback).not.toBeNull();

    const ok = await store.getState().createDiscipline("Artes");
    expect(ok).toBe(true);
    expect(store.getState().filter).toBe("active");
    expect(store.getState().restoreFeedback).toBeNull();
  });

  it("viewRestoredInActive is a no-op when restoreFeedback is null", async () => {
    const listMock = vi.fn(async () => []);
    const store = createDisciplinesStore(createMockUseCases({ list: listMock }));

    await store.getState().viewRestoredInActive();

    expect(listMock).not.toHaveBeenCalled();
  });

  it("viewRestoredInActive switches to active, reloads list, selects restored discipline, and clears restoreFeedback", async () => {
    const other = createSampleDto({ id: "id-other", name: "Álgebra" });
    const restored = createSampleDto({
      id: "id-restored",
      name: "Química",
      status: "active",
    });
    const listMock = vi.fn(async (input?: { readonly status?: string }) =>
      input?.status === "active" ? [other, restored] : [],
    );
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: listMock,
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");
    await store.getState().viewRestoredInActive();

    expect(store.getState().filter).toBe("active");
    expect(store.getState().items).toEqual([other, restored]);
    expect(store.getState().selectedId).toBe("id-restored");
    expect(store.getState().restoreFeedback).toBeNull();
    expect(store.getState().isLoading).toBe(false);
    expect(store.getState().loadError).toBeNull();
  });

  it("viewRestoredInActive clears RELOAD_AFTER_MUTATION bannerError on successful reload while preserving other mutation errors", async () => {
    const restored = createSampleDto({
      id: "id-restored",
      name: "Cálculo",
      status: "active",
    });
    const listMock = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("post-commit reload failed"))
      .mockResolvedValueOnce([restored])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([restored]);
    const trashMock = vi.fn(async () => {
      throw new KnowledgeDomainError("DISCIPLINE_NOT_ACTIVE", "inactive");
    });

    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: listMock,
        trash: trashMock,
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");
    expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");

    await store.getState().viewRestoredInActive();
    expect(store.getState().bannerError).toBeNull();

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");
    await store.getState().trashDiscipline("id-other");
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");

    await store.getState().viewRestoredInActive();
    expect(store.getState().filter).toBe("active");
    expect(store.getState().bannerError).toBe("errors.DISCIPLINE_NOT_ACTIVE");
  });

  it("viewRestoredInActive falls back to first active item when restored discipline is no longer returned", async () => {
    const firstActive = createSampleDto({ id: "id-first", name: "Economia" });
    const restored = createSampleDto({
      id: "id-restored",
      name: "Direito Penal",
      status: "active",
    });
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: vi.fn(async (input) =>
          input?.status === "active" ? [firstActive] : [],
        ),
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");
    await store.getState().viewRestoredInActive();

    expect(store.getState().selectedId).toBe("id-first");
    expect(store.getState().restoreFeedback).toBeNull();
  });

  it("viewRestoredInActive discards stale response if another filter change occurs in flight", async () => {
    let resolveActiveView!: (items: readonly DisciplineDto[]) => void;
    let resolveTrashedSwitch!: (items: readonly DisciplineDto[]) => void;
    const restored = createSampleDto({
      id: "id-restored",
      name: "Estatística",
      status: "active",
    });
    const trashedAgain = createSampleDto({
      id: "id-trashed-2",
      name: "Literatura",
      status: "trashed",
      trashedAt: "2026-12-22T10:00:00.000Z",
    });

    const listMock = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockImplementationOnce(
        () =>
          new Promise<readonly DisciplineDto[]>((resolve) => {
            resolveActiveView = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<readonly DisciplineDto[]>((resolve) => {
            resolveTrashedSwitch = resolve;
          }),
      );

    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: listMock,
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");

    const viewPromise = store.getState().viewRestoredInActive();
    const trashedPromise = store.getState().setFilter("trashed");

    resolveTrashedSwitch([trashedAgain]);
    await trashedPromise;

    resolveActiveView([restored]);
    await viewPromise;

    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().items).toEqual([trashedAgain]);
    expect(store.getState().selectedId).toBe("id-trashed-2");
    expect(store.getState().isLoading).toBe(false);
  });

  it("viewRestoredInActive records loadError when loading active list fails", async () => {
    const restored = createSampleDto({
      id: "id-restored",
      name: "Robótica",
      status: "active",
    });
    const store = createDisciplinesStore(
      createMockUseCases({
        restore: vi.fn(async () => restored),
        list: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockRejectedValueOnce(new Error("active load failed")),
      }),
    );

    await store.getState().setFilter("trashed");
    await store.getState().restoreDiscipline("id-restored");
    await store.getState().viewRestoredInActive();

    expect(store.getState().filter).toBe("active");
    expect(store.getState().items).toEqual([]);
    expect(store.getState().selectedId).toBeNull();
    expect(store.getState().restoreFeedback).toBeNull();
    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().isLoading).toBe(false);
  });
});
