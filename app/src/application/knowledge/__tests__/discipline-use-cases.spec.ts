import { describe, expect, it, vi } from "vitest";
import {
  Discipline,
  DisciplineId,
  DisciplineRepository,
  KnowledgeDomainEvent,
  LifecycleStatus,
  NodeName,
  TrashBatchId,
} from "../../../domain/knowledge";
import {
  Clock,
  IdGenerator,
  InProcessEventBus,
  UnitOfWork,
} from "../../shared";
import {
  CreateDisciplineUseCase,
  KnowledgeTransactionContext,
  ListDisciplinesUseCase,
  RenameDisciplineUseCase,
  RestoreDisciplineUseCase,
  TrashDisciplineUseCase,
} from "../index";

function cloneDiscipline(discipline: Discipline): Discipline {
  return Discipline.rehydrate({
    id: discipline.id,
    name: discipline.name,
    lifecycle:
      discipline.lifecycle.status === "active"
        ? { status: "active" }
        : {
            status: "trashed",
            trashedAt: discipline.lifecycle.trashedAt,
            batchId: discipline.lifecycle.batchId,
          },
  });
}

class InMemoryDisciplineRepository implements DisciplineRepository {
  private readonly store = new Map<string, Discipline>();
  private failOnSaveCount: number | null = null;
  private saveCalls = 0;

  public constructor(initial: readonly Discipline[] = []) {
    for (const discipline of initial) {
      this.store.set(discipline.id.value, cloneDiscipline(discipline));
    }
  }

  public snapshot(): Map<string, Discipline> {
    const copy = new Map<string, Discipline>();
    for (const [id, discipline] of this.store.entries()) {
      copy.set(id, cloneDiscipline(discipline));
    }
    return copy;
  }

  public restoreSnapshot(snapshot: Map<string, Discipline>): void {
    this.store.clear();
    for (const [id, discipline] of snapshot.entries()) {
      this.store.set(id, cloneDiscipline(discipline));
    }
  }

  public failOnSaveNumber(callNumber: number): void {
    this.failOnSaveCount = callNumber;
    this.saveCalls = 0;
  }

  public async findById(id: DisciplineId): Promise<Discipline | null> {
    const found = this.store.get(id.value);
    return found ? cloneDiscipline(found) : null;
  }

  public async listByLifecycle(
    status: LifecycleStatus,
  ): Promise<readonly Discipline[]> {
    return Array.from(this.store.values())
      .filter((discipline) => discipline.lifecycle.status === status)
      .map((discipline) => cloneDiscipline(discipline));
  }

  public async existsActiveByNormalizedName(
    normalizedName: string,
    excludeId?: DisciplineId,
  ): Promise<boolean> {
    for (const discipline of this.store.values()) {
      if (discipline.lifecycle.status !== "active") {
        continue;
      }
      if (excludeId && discipline.id.equals(excludeId)) {
        continue;
      }
      if (discipline.name.normalized === normalizedName) {
        return true;
      }
    }
    return false;
  }

  public async findByTrashBatchId(
    batchId: TrashBatchId,
  ): Promise<readonly Discipline[]> {
    return Array.from(this.store.values())
      .filter(
        (discipline) =>
          discipline.lifecycle.status === "trashed" &&
          discipline.lifecycle.batchId.equals(batchId),
      )
      .map((discipline) => cloneDiscipline(discipline));
  }

  public async save(discipline: Discipline): Promise<void> {
    this.saveCalls += 1;
    if (this.failOnSaveCount !== null && this.saveCalls === this.failOnSaveCount) {
      throw new Error("Simulated persistence failure");
    }
    this.store.set(discipline.id.value, cloneDiscipline(discipline));
  }
}

class InMemoryKnowledgeUnitOfWork
  implements UnitOfWork<KnowledgeTransactionContext>
{
  public committed = 0;
  public rolledBack = 0;
  public readonly repository: InMemoryDisciplineRepository;

  public constructor(repository: InMemoryDisciplineRepository) {
    this.repository = repository;
  }

  public async execute<T>(
    work: (context: KnowledgeTransactionContext) => Promise<T>,
  ): Promise<T> {
    const before = this.repository.snapshot();
    try {
      const result = await work({ disciplineRepository: this.repository });
      this.committed += 1;
      return result;
    } catch (error) {
      this.repository.restoreSnapshot(before);
      this.rolledBack += 1;
      throw error;
    }
  }
}

function createSequenceIds(prefix: string): IdGenerator {
  let next = 1;
  return {
    nextId: () => `${prefix}-${next++}`,
  };
}

function createFixedClock(iso: string): Clock {
  return {
    nowIso: () => iso,
  };
}

async function expectErrorCode(
  promise: Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  try {
    await promise;
    expect.unreachable(`Expected error with code "${expectedCode}"`);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).toHaveProperty("code", expectedCode);
  }
}

function createHarness() {
  const repository = new InMemoryDisciplineRepository();
  const unitOfWork = new InMemoryKnowledgeUnitOfWork(repository);
  const eventBus = new InProcessEventBus();
  const idGenerator = createSequenceIds("id");
  const clock = createFixedClock("2026-12-23T19:00:00.000Z");

  return {
    repository,
    unitOfWork,
    eventBus,
    idGenerator,
    clock,
    createDiscipline: new CreateDisciplineUseCase(
      unitOfWork,
      eventBus,
      idGenerator,
    ),
    renameDiscipline: new RenameDisciplineUseCase(unitOfWork, eventBus),
    trashDiscipline: new TrashDisciplineUseCase(
      unitOfWork,
      eventBus,
      idGenerator,
      clock,
    ),
    restoreDiscipline: new RestoreDisciplineUseCase(unitOfWork, eventBus),
    listDisciplines: new ListDisciplinesUseCase(repository),
  };
}

describe("Discipline application use cases", () => {
  it("creates a discipline and publishes discipline.created strictly after commit", async () => {
    const h = createHarness();
    const callOrder: string[] = [];

    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.created", (event) => {
      expect(h.unitOfWork.committed).toBe(1);
      callOrder.push(`event:${event.type}`);
    });

    const dto = await h.createDiscipline.execute({ name: "  Constitutional Law  " });

    expect(dto).toEqual({
      id: "id-1",
      name: "Constitutional Law",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    });
    expect(h.unitOfWork.committed).toBe(1);
    expect(callOrder).toEqual(["event:discipline.created"]);

    const active = await h.listDisciplines.execute({ status: "active" });
    expect(active).toEqual([dto]);
  });

  it("rejects empty name and duplicate active names (case-insensitive and accented) without publishing events", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.created", (event) => {
      published.push(event);
    });

    await expectErrorCode(
      h.createDiscipline.execute({ name: "   " }),
      "EMPTY_NODE_NAME",
    );
    expect(published).toHaveLength(0);

    await h.createDiscipline.execute({ name: "Direito Constitucional" });
    await h.createDiscipline.execute({ name: "Ética Profissional" });

    await expectErrorCode(
      h.createDiscipline.execute({ name: "direito constitucional" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    await expectErrorCode(
      h.createDiscipline.execute({ name: "ética profissional" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(2);
  });

  it("renames an active discipline and allows keeping the same normalized name", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      expect(h.unitOfWork.committed).toBe(2);
      events.push(event);
    });

    const created = await h.createDiscipline.execute({ name: "Calculus" });
    const renamed = await h.renameDiscipline.execute({
      disciplineId: created.id,
      name: "calculus",
    });

    expect(renamed.name).toBe("calculus");
    expect(events).toEqual([
      {
        type: "discipline.renamed",
        disciplineId: created.id,
        previousName: "Calculus",
        newName: "calculus",
      },
    ]);
  });

  it("rejects rename when missing, trashed, or colliding with another active discipline", async () => {
    const h = createHarness();
    const first = await h.createDiscipline.execute({ name: "Algebra" });
    const second = await h.createDiscipline.execute({ name: "Geometry" });
    await h.trashDiscipline.execute({ disciplineId: second.id });

    await expectErrorCode(
      h.renameDiscipline.execute({ disciplineId: "missing-id", name: "Logic" }),
      "DISCIPLINE_NOT_FOUND",
    );
    await expectErrorCode(
      h.renameDiscipline.execute({ disciplineId: second.id, name: "Logic" }),
      "DISCIPLINE_NOT_ACTIVE",
    );

    const third = await h.createDiscipline.execute({ name: "History" });
    await expectErrorCode(
      h.renameDiscipline.execute({ disciplineId: third.id, name: first.name }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
  });

  it("moves a discipline to trash with batch id and timestamp and lists by lifecycle", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.trashed", (event) => {
      events.push(event);
    });

    const created = await h.createDiscipline.execute({ name: "Physics" });
    const trashed = await h.trashDiscipline.execute({ disciplineId: created.id });

    expect(trashed).toEqual({
      id: created.id,
      name: "Physics",
      status: "trashed",
      trashedAt: "2026-12-23T19:00:00.000Z",
      trashBatchId: "id-2",
    });
    expect(events).toEqual([
      {
        type: "discipline.trashed",
        disciplineId: created.id,
        batchId: "id-2",
        trashedAt: "2026-12-23T19:00:00.000Z",
      },
    ]);
    expect(await h.listDisciplines.execute({ status: "active" })).toEqual([]);
    expect(await h.listDisciplines.execute({ status: "trashed" })).toEqual([
      trashed,
    ]);
  });

  it("rejects trashing a missing or already-trashed discipline", async () => {
    const h = createHarness();
    const created = await h.createDiscipline.execute({ name: "Biology" });
    await h.trashDiscipline.execute({ disciplineId: created.id });

    await expectErrorCode(
      h.trashDiscipline.execute({ disciplineId: "missing-id" }),
      "DISCIPLINE_NOT_FOUND",
    );
    await expectErrorCode(
      h.trashDiscipline.execute({ disciplineId: created.id }),
      "INVALID_LIFECYCLE_TRANSITION",
    );
  });

  it("restores all disciplines in the same trash batch atomically and publishes events post-commit", async () => {
    const h = createHarness();
    const restoredEvents: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        expect(h.unitOfWork.committed).toBe(1);
        restoredEvents.push(event);
      },
    );

    const sharedBatch = TrashBatchId.create("batch-99");
    const first = Discipline.rehydrate({
      id: DisciplineId.create("d-1"),
      name: NodeName.create("Tax Law"),
      lifecycle: {
        status: "trashed",
        trashedAt: "2026-12-23T18:00:00.000Z",
        batchId: sharedBatch,
      },
    });
    const second = Discipline.rehydrate({
      id: DisciplineId.create("d-2"),
      name: NodeName.create("Civil Law"),
      lifecycle: {
        status: "trashed",
        trashedAt: "2026-12-23T18:00:00.000Z",
        batchId: sharedBatch,
      },
    });

    await h.repository.save(first);
    await h.repository.save(second);

    const restored = await h.restoreDiscipline.execute({ disciplineId: "d-1" });

    expect(restored).toEqual({
      id: "d-1",
      name: "Tax Law",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    });
    const active = await h.listDisciplines.execute({ status: "active" });
    expect(active.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
    expect(restoredEvents).toHaveLength(2);
  });

  it("rolls back batch restore if any discipline in the batch conflicts with an active name", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        published.push(event);
      },
    );

    await h.createDiscipline.execute({ name: "Civil Law" });
    const sharedBatch = TrashBatchId.create("batch-conflict");
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-1"),
        name: NodeName.create("Tax Law"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-2"),
        name: NodeName.create("civil law"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );

    await expectErrorCode(
      h.restoreDiscipline.execute({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.listDisciplines.execute({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("rejects restore when discipline is missing or already active", async () => {
    const h = createHarness();
    const created = await h.createDiscipline.execute({ name: "Philosophy" });

    await expectErrorCode(
      h.restoreDiscipline.execute({ disciplineId: "missing-id" }),
      "DISCIPLINE_NOT_FOUND",
    );
    await expectErrorCode(
      h.restoreDiscipline.execute({ disciplineId: created.id }),
      "DISCIPLINE_NOT_TRASHED",
    );
  });

  it("rolls back all writes and emits zero events on persistence failure", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        published.push(event);
      },
    );

    const sharedBatch = TrashBatchId.create("batch-fail");
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-1"),
        name: NodeName.create("Logic"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-2"),
        name: NodeName.create("Ethics"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );

    h.repository.failOnSaveNumber(2);

    await expect(
      h.restoreDiscipline.execute({ disciplineId: "d-1" }),
    ).rejects.toThrow("Simulated persistence failure");

    expect(h.unitOfWork.rolledBack).toBe(1);
    expect(published).toHaveLength(0);
    const trashed = await h.listDisciplines.execute({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("supports InProcessEventBus subscribe, unsubscribe, publish, and async publishAll", async () => {
    const bus = new InProcessEventBus();
    const syncHandler = vi.fn();
    const asyncHandler = vi.fn(async () => {
      await Promise.resolve();
    });

    const unsubscribe = bus.subscribe("discipline.created", syncHandler);
    bus.subscribe("discipline.created", asyncHandler);

    const firstEvent: KnowledgeDomainEvent = {
      type: "discipline.created",
      disciplineId: "1",
      name: "Math",
    };
    const secondEvent: KnowledgeDomainEvent = {
      type: "discipline.created",
      disciplineId: "2",
      name: "Physics",
    };

    await bus.publish(firstEvent);
    expect(syncHandler).toHaveBeenCalledTimes(1);
    expect(asyncHandler).toHaveBeenCalledTimes(1);

    unsubscribe();
    await bus.publishAll([secondEvent]);
    expect(syncHandler).toHaveBeenCalledTimes(1);
    expect(asyncHandler).toHaveBeenCalledTimes(2);
  });

  it("rejects batch restore when two disciplines in the same batch share a normalized name", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        published.push(event);
      },
    );

    const sharedBatch = TrashBatchId.create("batch-intra-conflict");
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-1"),
        name: NodeName.create("Administrative Law"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-2"),
        name: NodeName.create("administrative law"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );

    await expectErrorCode(
      h.restoreDiscipline.execute({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.listDisciplines.execute({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });
});
