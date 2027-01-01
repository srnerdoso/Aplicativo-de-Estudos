import { describe, expect, it } from "vitest";
import { DisciplineDto, SubjectDto } from "../../../application/knowledge";
import {
  KnowledgeDomainError,
  LifecycleStatus,
} from "../../../domain/knowledge";
import { createInMemorySubjectIpcClient } from "../../composition/disciplines-runtime";
import { createDisciplinesStore } from "../disciplines-store";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeDiscipline(id: string, name: string): DisciplineDto {
  return {
    id,
    name,
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  };
}

function makeSubject(
  id: string,
  disciplineId: string,
  name: string,
): SubjectDto {
  return {
    id,
    disciplineId,
    name,
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  };
}

describe("disciplines store with paired subjects loading", () => {
  it("fails the whole load on partial failure (disciplines ok, subjects error) and recovers on retry", async () => {
    let subjectCalls = 0;
    const store = createDisciplinesStore(
      {
        create: async () => {
          throw new Error("unused");
        },
        rename: async () => {
          throw new Error("unused");
        },
        trash: async () => {
          throw new Error("unused");
        },
        restore: async () => {
          throw new Error("unused");
        },
        list: async () => [makeDiscipline("d1", "Álgebra")],
      },
      {
        list: async () => {
          subjectCalls += 1;
          if (subjectCalls === 1) {
            throw new Error("STORAGE_ERROR");
          }
          return [makeSubject("s1", "d1", "Matrizes")];
        },
      },
    );

    await store.getState().loadDisciplines();

    expect(store.getState().isLoading).toBe(false);
    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().items).toEqual([]);
    expect(store.getState().subjects).toEqual([]);

    await store.getState().loadDisciplines();

    expect(store.getState().loadError).toBeNull();
    expect(store.getState().items).toHaveLength(1);
    expect(store.getState().subjects).toHaveLength(1);
  });

  it("clears lists, selection and expandedIds immediately on setFilter and keeps them clean if request rejects", async () => {
    const req = deferred<readonly DisciplineDto[]>();
    const store = createDisciplinesStore(
      {
        create: async () => {
          throw new Error("unused");
        },
        rename: async () => {
          throw new Error("unused");
        },
        trash: async () => {
          throw new Error("unused");
        },
        restore: async () => {
          throw new Error("unused");
        },
        list: async (input) => {
          if (input?.status === "trashed") {
            return req.promise;
          }
          return [makeDiscipline("d1", "Álgebra")];
        },
      },
      {
        list: async () => [makeSubject("s1", "d1", "Matrizes")],
      },
    );

    await store.getState().loadDisciplines("active");
    store.getState().toggleExpanded("d1");
    expect(store.getState().expandedIds).toEqual(["d1"]);

    const pending = store.getState().setFilter("trashed");

    expect(store.getState().isLoading).toBe(true);
    expect(store.getState().items).toEqual([]);
    expect(store.getState().subjects).toEqual([]);
    expect(store.getState().selectedNode).toBeNull();
    expect(store.getState().expandedIds).toEqual([]);

    req.reject(new Error("STORAGE_ERROR"));
    await pending;

    expect(store.getState().isLoading).toBe(false);
    expect(store.getState().loadError).toBe("errors.GENERIC");
    expect(store.getState().items).toEqual([]);
    expect(store.getState().subjects).toEqual([]);
  });

  it("discards stale responses and errors from earlier tab requests via loadSeq", async () => {
    const req1 = deferred<readonly DisciplineDto[]>();
    const req2 = deferred<readonly DisciplineDto[]>();
    let activeCalls = 0;

    const store = createDisciplinesStore(
      {
        create: async () => {
          throw new Error("unused");
        },
        rename: async () => {
          throw new Error("unused");
        },
        trash: async () => {
          throw new Error("unused");
        },
        restore: async () => {
          throw new Error("unused");
        },
        list: async (input) => {
          if (input?.status === "trashed") {
            return req2.promise;
          }
          activeCalls += 1;
          if (activeCalls === 1) {
            return req1.promise;
          }
          return [];
        },
      },
      {
        list: async () => [],
      },
    );

    const p1 = store.getState().setFilter("active");
    const p2 = store.getState().setFilter("trashed");

    req2.resolve([
      {
        id: "d-trash",
        name: "História",
        status: "trashed",
        trashedAt: "2026-12-30T10:00:00Z",
        trashBatchId: "b1",
      },
    ]);
    await p2;

    req1.reject(new Error("LATE_ERROR"));
    await p1;

    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().loadError).toBeNull();
    expect(store.getState().items.map((d) => d.id)).toEqual(["d-trash"]);
  });

  it("discards late resolved responses from earlier tab requests via loadSeq", async () => {
    const req1 = deferred<readonly DisciplineDto[]>();
    const req2 = deferred<readonly DisciplineDto[]>();
    let activeCalls = 0;

    const store = createDisciplinesStore(
      {
        create: async () => {
          throw new Error("unused");
        },
        rename: async () => {
          throw new Error("unused");
        },
        trash: async () => {
          throw new Error("unused");
        },
        restore: async () => {
          throw new Error("unused");
        },
        list: async (input) => {
          if (input?.status === "trashed") {
            return req2.promise;
          }
          activeCalls += 1;
          if (activeCalls === 1) {
            return req1.promise;
          }
          return [];
        },
      },
      {
        list: async () => [],
      },
    );

    const p1 = store.getState().setFilter("active");
    const p2 = store.getState().setFilter("trashed");

    req2.resolve([
      {
        id: "d-trash",
        name: "História",
        status: "trashed",
        trashedAt: "2026-12-30T10:00:00Z",
        trashBatchId: "b1",
      },
    ]);
    await p2;

    req1.resolve([makeDiscipline("d-late", "Atrasada")]);
    await p1;

    expect(store.getState().filter).toBe("trashed");
    expect(store.getState().isLoading).toBe(false);
    expect(store.getState().loadError).toBeNull();
    expect(store.getState().items.map((d) => d.id)).toEqual(["d-trash"]);
    expect(store.getState().selectedNode).toEqual({
      kind: "discipline",
      id: "d-trash",
    });
  });

  it("validates status and disciplineId strictly in in-memory SubjectIpcClient", async () => {
    const ipc = createInMemorySubjectIpcClient();

    for (const invalidStatus of ["deleted", "", "ACTIVE", " active "]) {
      await expect(
        ipc.listSubjects(invalidStatus as unknown as LifecycleStatus),
      ).rejects.toMatchObject({
        code: "INVALID_LIFECYCLE_TRANSITION",
      } satisfies Partial<KnowledgeDomainError>);
    }

    for (const invalidDisciplineId of ["", "   "]) {
      await expect(
        ipc.listSubjects("active", invalidDisciplineId),
      ).rejects.toMatchObject({
        code: "INVALID_IDENTIFIER",
      } satisfies Partial<KnowledgeDomainError>);
    }
  });
});
