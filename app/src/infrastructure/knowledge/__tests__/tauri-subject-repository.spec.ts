import { describe, expect, it, vi } from "vitest";
import {
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
  Subject,
  SubjectId,
  TrashBatchId,
} from "../../../domain/knowledge";
import {
  InfrastructureError,
  SubjectIpcClient,
  SubjectRecord,
  TauriSubjectRepository,
  fromSubjectRecord,
  toSubjectRecord,
} from "../index";

function createSubject(
  id = "sub-1",
  disciplineId = "disc-1",
  name = "Algebra",
): Subject {
  return Subject.create(
    SubjectId.create(id),
    DisciplineId.create(disciplineId),
    NodeName.create(name),
  );
}

function createMockIpc(
  overrides: Partial<SubjectIpcClient> = {},
): SubjectIpcClient {
  return {
    listSubjects: vi.fn().mockResolvedValue([]),
    getSubjectById: vi.fn().mockResolvedValue(null),
    findSubjectsByTrashBatch: vi.fn().mockResolvedValue([]),
    existsActiveSubjectByNormalizedName: vi.fn().mockResolvedValue(false),
    saveKnowledgeBatch: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("fromSubjectRecord / toSubjectRecord", () => {
  it("round-trips active and trashed subjects", () => {
    const active = createSubject("sub-1", "disc-1", "Algebra");
    const activeRecord = toSubjectRecord(active);
    expect(activeRecord).toEqual({
      id: "sub-1",
      disciplineId: "disc-1",
      name: "Algebra",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    });
    const rehydratedActive = fromSubjectRecord(activeRecord);
    expect(rehydratedActive.id.value).toBe("sub-1");
    expect(rehydratedActive.disciplineId.value).toBe("disc-1");
    expect(rehydratedActive.name.value).toBe("Algebra");
    expect(rehydratedActive.lifecycle.status).toBe("active");

    const trashed = createSubject("sub-2", "disc-1", "Geometry");
    trashed.moveToTrash(TrashBatchId.create("batch-1"), "2026-01-01T00:00:00Z");
    const trashedRecord = toSubjectRecord(trashed);
    const rehydratedTrashed = fromSubjectRecord(trashedRecord);
    expect(rehydratedTrashed.lifecycle).toEqual({
      status: "trashed",
      trashedAt: "2026-01-01T00:00:00Z",
      batchId: TrashBatchId.create("batch-1"),
    });
  });

  it("throws KnowledgeDomainError on invalid lifecycle status", () => {
    const corrupted = {
      id: "sub-1",
      disciplineId: "disc-1",
      name: "Algebra",
      status: "archived",
      trashedAt: null,
      trashBatchId: null,
    } as unknown as SubjectRecord;

    expect(() => fromSubjectRecord(corrupted)).toThrow(KnowledgeDomainError);
    expect(() => fromSubjectRecord(corrupted)).toThrow(
      /Invalid lifecycle status/,
    );
  });

  it("throws KnowledgeDomainError when active record has trash metadata", () => {
    const corrupted: SubjectRecord = {
      id: "sub-1",
      disciplineId: "disc-1",
      name: "Algebra",
      status: "active",
      trashedAt: "2026-01-01T00:00:00Z",
      trashBatchId: null,
    };

    expect(() => fromSubjectRecord(corrupted)).toThrow(KnowledgeDomainError);
  });

  it("throws KnowledgeDomainError when trashed record is missing metadata", () => {
    const corrupted: SubjectRecord = {
      id: "sub-1",
      disciplineId: "disc-1",
      name: "Algebra",
      status: "trashed",
      trashedAt: null,
      trashBatchId: "batch-1",
    };

    expect(() => fromSubjectRecord(corrupted)).toThrow(KnowledgeDomainError);
  });
});

describe("TauriSubjectRepository", () => {
  it("reads staged subject before calling IPC on findById", async () => {
    const ipc = createMockIpc();
    const repo = new TauriSubjectRepository(ipc);
    const subject = createSubject("sub-1", "disc-1", "Algebra");

    await repo.save(subject);
    const found = await repo.findById(SubjectId.create("sub-1"));

    expect(found?.name.value).toBe("Algebra");
    expect(ipc.getSubjectById).not.toHaveBeenCalled();
  });

  it("merges persisted and staged subjects on listByLifecycle with disciplineId filter", async () => {
    const persisted: SubjectRecord[] = [
      {
        id: "sub-1",
        disciplineId: "disc-1",
        name: "Algebra",
        status: "active",
        trashedAt: null,
        trashBatchId: null,
      },
      {
        id: "sub-2",
        disciplineId: "disc-1",
        name: "Geometry",
        status: "active",
        trashedAt: null,
        trashBatchId: null,
      },
    ];
    const ipc = createMockIpc({
      listSubjects: vi.fn().mockResolvedValue(persisted),
    });
    const repo = new TauriSubjectRepository(ipc);

    // Stage trashing sub-2 and adding sub-3 in disc-1, plus sub-4 in disc-2
    const trashedSub2 = createSubject("sub-2", "disc-1", "Geometry");
    trashedSub2.moveToTrash(
      TrashBatchId.create("batch-1"),
      "2026-01-01T00:00:00Z",
    );
    await repo.save(trashedSub2);
    await repo.save(createSubject("sub-3", "disc-1", "Calculus"));
    await repo.save(createSubject("sub-4", "disc-2", "Physics"));

    const activeInDisc1 = await repo.listByLifecycle(
      "active",
      DisciplineId.create("disc-1"),
    );

    expect(ipc.listSubjects).toHaveBeenCalledWith("active", "disc-1");
    expect(activeInDisc1.map((s) => s.id.value)).toEqual(["sub-1", "sub-3"]);
  });

  it("checks staged and persisted subjects on existsActiveByNormalizedName", async () => {
    const persisted: SubjectRecord[] = [
      {
        id: "sub-1",
        disciplineId: "disc-1",
        name: "Algebra",
        status: "active",
        trashedAt: null,
        trashBatchId: null,
      },
    ];
    const ipc = createMockIpc({
      existsActiveSubjectByNormalizedName: vi.fn().mockResolvedValue(true),
      listSubjects: vi.fn().mockResolvedValue(persisted),
    });
    const repo = new TauriSubjectRepository(ipc);

    // Trash sub-1 in staging -> should no longer count as active
    const trashedSub1 = createSubject("sub-1", "disc-1", "Algebra");
    trashedSub1.moveToTrash(
      TrashBatchId.create("batch-1"),
      "2026-01-01T00:00:00Z",
    );
    await repo.save(trashedSub1);

    const exists = await repo.existsActiveByNormalizedName(
      DisciplineId.create("disc-1"),
      "algebra",
    );
    expect(exists).toBe(false);

    // Stage a new active subject with same name
    await repo.save(createSubject("sub-2", "disc-1", "Algebra"));
    expect(
      await repo.existsActiveByNormalizedName(
        DisciplineId.create("disc-1"),
        "  ALGEBRA ",
      ),
    ).toBe(true);
    expect(
      await repo.existsActiveByNormalizedName(
        DisciplineId.create("disc-1"),
        "algebra",
        SubjectId.create("sub-2"),
      ),
    ).toBe(false);
  });

  it("merges staged and persisted subjects on findByTrashBatchId", async () => {
    const ipc = createMockIpc({
      findSubjectsByTrashBatch: vi.fn().mockResolvedValue([
        {
          id: "sub-1",
          disciplineId: "disc-1",
          name: "Algebra",
          status: "trashed",
          trashedAt: "2026-01-01T00:00:00Z",
          trashBatchId: "batch-1",
        },
      ]),
    });
    const repo = new TauriSubjectRepository(ipc);

    // Restore sub-1 in staging, trash sub-2 into batch-1
    await repo.save(createSubject("sub-1", "disc-1", "Algebra"));
    const sub2 = createSubject("sub-2", "disc-1", "Geometry");
    sub2.moveToTrash(TrashBatchId.create("batch-1"), "2026-01-01T00:00:00Z");
    await repo.save(sub2);

    const found = await repo.findByTrashBatchId(TrashBatchId.create("batch-1"));
    expect(found.map((s) => s.id.value)).toEqual(["sub-2"]);
  });

  it("maps IPC errors to InfrastructureError / KnowledgeDomainError", async () => {
    const ipc = createMockIpc({
      getSubjectById: vi.fn().mockRejectedValue({
        code: "STORAGE_ERROR",
        message: "DB locked",
      }),
    });
    const repo = new TauriSubjectRepository(ipc);

    await expect(
      repo.findById(SubjectId.create("sub-1")),
    ).rejects.toBeInstanceOf(InfrastructureError);
  });
});
