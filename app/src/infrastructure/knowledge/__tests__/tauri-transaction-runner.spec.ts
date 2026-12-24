import { describe, expect, it } from "vitest";
import { ApplicationError } from "../../../application/shared/application-error";
import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
  TrashBatchId,
  normalizeNodeName,
} from "../../../domain/knowledge";
import {
  DisciplineIpcClient,
  DisciplineRecord,
  InfrastructureError,
  mapIpcError,
} from "../tauri-discipline-ipc";
import { TauriKnowledgeTransactionRunner } from "../tauri-transaction-runner";

class FakeDisciplineIpcClient implements DisciplineIpcClient {
  public readonly records = new Map<string, DisciplineRecord>();
  public batchCalls: (readonly DisciplineRecord[])[] = [];
  public failNextBatchWith: unknown = null;

  public async listDisciplines(status?: "active" | "trashed") {
    const all = Array.from(this.records.values());
    return status ? all.filter((r) => r.status === status) : all;
  }

  public async getDisciplineById(id: string) {
    return this.records.get(id) ?? null;
  }

  public async findDisciplinesByTrashBatch(batchId: string) {
    return Array.from(this.records.values()).filter(
      (r) => r.trashBatchId === batchId,
    );
  }

  public async existsActiveDisciplineName(
    normalizedName: string,
    excludeId?: string,
  ) {
    const target = normalizeNodeName(normalizedName);
    return Array.from(this.records.values()).some(
      (r) =>
        r.status === "active" &&
        r.id !== excludeId &&
        normalizeNodeName(r.name) === target,
    );
  }

  public async saveDisciplinesBatch(records: readonly DisciplineRecord[]) {
    if (this.failNextBatchWith !== null) {
      const error = this.failNextBatchWith;
      this.failNextBatchWith = null;
      throw error;
    }
    this.batchCalls.push(records);
    for (const record of records) {
      this.records.set(record.id, record);
    }
  }
}

describe("TauriKnowledgeTransactionRunner", () => {
  it("flushes staged writes in a single atomic batch on success", async () => {
    const ipc = new FakeDisciplineIpcClient();
    const runner = new TauriKnowledgeTransactionRunner(ipc);

    await runner.execute(async ({ disciplineRepository }) => {
      const first = Discipline.create(
        DisciplineId.create("d1"),
        NodeName.create("Mathematics"),
      );
      const second = Discipline.create(
        DisciplineId.create("d2"),
        NodeName.create("Physics"),
      );
      second.moveToTrash(TrashBatchId.create("b1"), "2026-01-01T00:00:00Z");

      await disciplineRepository.save(first);
      await disciplineRepository.save(second);

      // Reads within the same transaction observe staged writes.
      const found = await disciplineRepository.findById(
        DisciplineId.create("d1"),
      );
      expect(found?.name.value).toBe("Mathematics");
    });

    expect(ipc.batchCalls).toHaveLength(1);
    expect(ipc.batchCalls[0]).toHaveLength(2);
    expect(ipc.records.get("d1")?.status).toBe("active");
    expect(ipc.records.get("d2")?.status).toBe("trashed");
  });

  it("discards staged writes when the work callback throws", async () => {
    const ipc = new FakeDisciplineIpcClient();
    const runner = new TauriKnowledgeTransactionRunner(ipc);

    await expect(
      runner.execute(async ({ disciplineRepository }) => {
        const discipline = Discipline.create(
          DisciplineId.create("d1"),
          NodeName.create("Biology"),
        );
        await disciplineRepository.save(discipline);
        throw new Error("simulated failure");
      }),
    ).rejects.toThrow("simulated failure");

    expect(ipc.batchCalls).toHaveLength(0);
    expect(ipc.records.size).toBe(0);
  });

  it("maps structured IPC error payloads to typed domain, application, and infrastructure errors", () => {
    const domainErr = mapIpcError({
      code: "DUPLICATE_DISCIPLINE_NAME",
      message: "already exists",
    });
    expect(domainErr).toBeInstanceOf(KnowledgeDomainError);
    expect((domainErr as KnowledgeDomainError).code).toBe(
      "DUPLICATE_DISCIPLINE_NAME",
    );

    const appErr = mapIpcError({
      code: "DISCIPLINE_NOT_FOUND",
      message: "missing",
    });
    expect(appErr).toBeInstanceOf(ApplicationError);
    expect((appErr as ApplicationError).code).toBe("DISCIPLINE_NOT_FOUND");

    const infraErr = mapIpcError({
      code: "STORAGE_ERROR",
      message: "disk full",
    });
    expect(infraErr).toBeInstanceOf(InfrastructureError);
    expect((infraErr as InfrastructureError).code).toBe("STORAGE_ERROR");
  });
});
