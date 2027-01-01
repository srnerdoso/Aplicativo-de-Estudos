import { describe, expect, it } from "vitest";
import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
} from "../../../domain/knowledge";
import {
  DisciplineIpcClient,
  DisciplineRecord,
} from "../tauri-discipline-ipc";
import {
  TauriDisciplineRepository,
  fromDisciplineRecord,
} from "../tauri-discipline-repository";

function createFakeIpcClient(
  overrides: Partial<DisciplineIpcClient> = {},
): DisciplineIpcClient {
  return {
    listDisciplines: async () => [],
    getDisciplineById: async () => null,
    findDisciplinesByTrashBatch: async () => [],
    existsActiveDisciplineName: async () => false,
    saveDisciplinesBatch: async () => {},
    ...overrides,
  };
}

describe("TauriDisciplineRepository", () => {
  it("rejects rehydrating corrupted trashed records with missing or invalid trashedAt", () => {
    const samples: ReadonlyArray<string | null> = [null, "", "invalid-date"];

    for (const trashedAt of samples) {
      const record: DisciplineRecord = {
        id: "d-1",
        name: "Physics",
        status: "trashed",
        trashedAt,
        trashBatchId: "batch-1",
      };

      try {
        fromDisciplineRecord(record);
        expect.fail(
          `Expected trashedAt=${JSON.stringify(trashedAt)} to throw`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe(
          "INVALID_TRASH_TIMESTAMP",
        );
      }
    }
  });

  it("rejects rehydrating corrupted trashed records with missing or blank trashBatchId", () => {
    const samples: ReadonlyArray<string | null> = [null, "   "];

    for (const trashBatchId of samples) {
      const record: DisciplineRecord = {
        id: "d-1",
        name: "Physics",
        status: "trashed",
        trashedAt: "2026-12-23T12:00:00.000Z",
        trashBatchId,
      };

      try {
        fromDisciplineRecord(record);
        expect.fail(
          `Expected trashBatchId=${JSON.stringify(trashBatchId)} to throw`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe("INVALID_IDENTIFIER");
      }
    }
  });

  it("propagates semantic error from listByLifecycle when a persisted trashed record is corrupted", async () => {
    const ipc = createFakeIpcClient({
      listDisciplines: async () => [
        {
          id: "d-corrupt",
          name: "History",
          status: "trashed",
          trashedAt: "not-an-iso-timestamp",
          trashBatchId: "batch-1",
        },
      ],
    });
    const repository = new TauriDisciplineRepository(ipc);

    try {
      await repository.listByLifecycle("trashed");
      expect.fail("Expected corrupted persisted record to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_TRASH_TIMESTAMP",
      );
    }
  });

  it("detects active name conflicts with Unicode NFD and collapsed internal whitespace across staged and persisted records", async () => {
    const persistedActive: DisciplineRecord = {
      id: "d-persisted",
      name: "Direito   Civil",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    };
    const ipc = createFakeIpcClient({
      existsActiveDisciplineName: async () => true,
      listDisciplines: async () => [persistedActive],
    });
    const repository = new TauriDisciplineRepository(ipc);

    // Staged record in NFC detected when querying with NFD
    await repository.save(
      Discipline.create(
        DisciplineId.create("d-staged"),
        NodeName.create("Matemática"),
      ),
    );
    expect(
      await repository.existsActiveByNormalizedName("Matema\u0301tica"),
    ).toBe(true);

    // Persisted record with multiple internal spaces detected when querying with collapsed spaces
    expect(
      await repository.existsActiveByNormalizedName("direito civil"),
    ).toBe(true);
    expect(
      await repository.existsActiveByNormalizedName("Direito   Civil"),
    ).toBe(true);

    // Excluded persisted id should not report a conflict with itself
    expect(
      await repository.existsActiveByNormalizedName(
        "direito civil",
        DisciplineId.create("d-persisted"),
      ),
    ).toBe(false);
  });

  it("throws KnowledgeDomainError on corrupted or invalid discipline records", () => {
    expect(() =>
      fromDisciplineRecord({
        id: "d-1",
        name: "Math",
        status: "corrupted" as unknown as "active",
        trashedAt: null,
        trashBatchId: null,
      }),
    ).toThrow(KnowledgeDomainError);

    expect(() =>
      fromDisciplineRecord({
        id: "d-1",
        name: "Math",
        status: "active",
        trashedAt: "2026-01-01T00:00:00Z",
        trashBatchId: null,
      }),
    ).toThrow(KnowledgeDomainError);

    expect(() =>
      fromDisciplineRecord({
        id: "d-1",
        name: "Math",
        status: "trashed",
        trashedAt: null,
        trashBatchId: "batch-1",
      }),
    ).toThrow(KnowledgeDomainError);
  });
});
