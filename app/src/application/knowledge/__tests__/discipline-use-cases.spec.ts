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
  TransactionRunner,
  createInProcessEventBus,
} from "../../shared";
import {
  KnowledgeTransactionContext,
  createDisciplineUseCases,
  listDisciplines,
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

class InMemoryKnowledgeTransactionRunner
  implements TransactionRunner<KnowledgeTransactionContext>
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
  const transaction = new InMemoryKnowledgeTransactionRunner(repository);
  const eventBus = createInProcessEventBus();
  const idGenerator = createSequenceIds("id");
  const clock = createFixedClock("2026-12-23T19:00:00.000Z");

  const useCases = createDisciplineUseCases({
    transaction,
    eventBus,
    idGenerator,
    clock,
    disciplineRepository: repository,
  });

  return {
    repository,
    transaction,
    eventBus,
    idGenerator,
    clock,
    useCases,
  };
}

describe("Discipline application use cases", () => {
  it("creates a discipline and publishes discipline.created strictly after commit", async () => {
    const h = createHarness();
    const callOrder: string[] = [];

    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.created", (event) => {
      expect(h.transaction.committed).toBe(1);
      callOrder.push(`event:${event.type}`);
    });

    const dto = await h.useCases.create({ name: "  Constitutional Law  " });

    expect(dto).toEqual({
      id: "id-1",
      name: "Constitutional Law",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    });
    expect(h.transaction.committed).toBe(1);
    expect(callOrder).toEqual(["event:discipline.created"]);

    const active = await h.useCases.list({ status: "active" });
    expect(active).toEqual([dto]);
    expect(await listDisciplines({ disciplineRepository: h.repository })).toEqual([
      dto,
    ]);
  });

  it("rejects duplicate active names without publishing events", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.created", (event) => {
      published.push(event);
    });

    await h.useCases.create({ name: "Direito Constitucional" });

    await expectErrorCode(
      h.useCases.create({ name: "direito constitucional" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(1);
  });

  it("renames an active discipline and allows keeping the same normalized name", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      expect(h.transaction.committed).toBe(2);
      events.push(event);
    });

    const created = await h.useCases.create({ name: "Calculus" });
    const renamed = await h.useCases.rename({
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

  it("rejects rename when missing or colliding with another active discipline", async () => {
    const h = createHarness();
    const first = await h.useCases.create({ name: "Algebra" });
    const second = await h.useCases.create({ name: "History" });

    await expectErrorCode(
      h.useCases.rename({ disciplineId: "missing-id", name: "Logic" }),
      "DISCIPLINE_NOT_FOUND",
    );
    await expectErrorCode(
      h.useCases.rename({ disciplineId: second.id, name: first.name }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
  });

  it("moves a discipline to trash with batch id and timestamp and lists by lifecycle", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.trashed", (event) => {
      events.push(event);
    });

    const created = await h.useCases.create({ name: "Physics" });
    const trashed = await h.useCases.trash({ disciplineId: created.id });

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
    expect(await h.useCases.list({ status: "active" })).toEqual([]);
    expect(await h.useCases.list({ status: "trashed" })).toEqual([
      trashed,
    ]);
  });

  it("rejects trashing a missing discipline", async () => {
    const h = createHarness();

    await expectErrorCode(
      h.useCases.trash({ disciplineId: "missing-id" }),
      "DISCIPLINE_NOT_FOUND",
    );
  });

  it("restores all disciplines in the same trash batch atomically and publishes events post-commit", async () => {
    const h = createHarness();
    const restoredEvents: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        expect(h.transaction.committed).toBe(1);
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

    const restored = await h.useCases.restore({ disciplineId: "d-1" });

    expect(restored).toEqual({
      id: "d-1",
      name: "Tax Law",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    });
    const active = await h.useCases.list({ status: "active" });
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

    await h.useCases.create({ name: "Civil Law" });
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
      h.useCases.restore({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("rejects restore when discipline is missing or already active", async () => {
    const h = createHarness();
    const created = await h.useCases.create({ name: "Philosophy" });

    await expectErrorCode(
      h.useCases.restore({ disciplineId: "missing-id" }),
      "DISCIPLINE_NOT_FOUND",
    );
    await expectErrorCode(
      h.useCases.restore({ disciplineId: created.id }),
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
      h.useCases.restore({ disciplineId: "d-1" }),
    ).rejects.toThrow("Simulated persistence failure");

    expect(h.transaction.rolledBack).toBe(1);
    expect(published).toHaveLength(0);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("supports createInProcessEventBus subscribe, unsubscribe, publish, async publishAll, and destructured calls", async () => {
    const { subscribe, publish, publishAll } = createInProcessEventBus();
    const syncHandler = vi.fn();
    const asyncHandler = vi.fn(async () => {
      await Promise.resolve();
    });

    const unsubscribe = subscribe("discipline.created", syncHandler);
    subscribe("discipline.created", asyncHandler);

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

    await publish(firstEvent);
    expect(syncHandler).toHaveBeenCalledTimes(1);
    expect(asyncHandler).toHaveBeenCalledTimes(1);

    unsubscribe();
    await publishAll([secondEvent]);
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
      h.useCases.restore({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("skips persistence, uniqueness check, and event publication when renaming to the exact same sanitized name", async () => {
    const h = createHarness();
    const renamedEvents: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      renamedEvents.push(event);
    });

    const physics = await h.useCases.create({ name: "Física" });
    const civilLaw = await h.useCases.create({ name: "Direito Civil" });
    const calculus = await h.useCases.create({ name: "Calculus" });

    const saveSpy = vi.spyOn(h.repository, "save");
    const existsSpy = vi.spyOn(h.repository, "existsActiveByNormalizedName");

    const sameTrimmed = await h.useCases.rename({
      disciplineId: physics.id,
      name: "  Física  ",
    });
    const sameNfd = await h.useCases.rename({
      disciplineId: physics.id,
      name: "Fi\u0301sica",
    });
    const sameCollapsed = await h.useCases.rename({
      disciplineId: civilLaw.id,
      name: "Direito   Civil",
    });

    expect(sameTrimmed).toEqual(physics);
    expect(sameNfd).toEqual(physics);
    expect(sameCollapsed).toEqual(civilLaw);
    expect(saveSpy).toHaveBeenCalledTimes(0);
    expect(existsSpy).toHaveBeenCalledTimes(0);
    expect(renamedEvents).toHaveLength(0);

    const caseChanged = await h.useCases.rename({
      disciplineId: calculus.id,
      name: "calculus",
    });
    expect(caseChanged.name).toBe("calculus");
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(existsSpy).toHaveBeenCalledTimes(1);
    expect(renamedEvents).toEqual([
      {
        type: "discipline.renamed",
        disciplineId: calculus.id,
        previousName: "Calculus",
        newName: "calculus",
      },
    ]);
  });

  it("sorts active disciplines with pt-BR collation and deterministic id tie-breaker", async () => {
    const rawDisciplines = [
      Discipline.create(DisciplineId.create("d-5"), NodeName.create("Zootecnia")),
      Discipline.create(DisciplineId.create("d-b"), NodeName.create("Ética")),
      Discipline.create(DisciplineId.create("d-3"), NodeName.create("Física")),
      Discipline.create(DisciplineId.create("d-2"), NodeName.create("Biologia")),
      Discipline.create(DisciplineId.create("d-a"), NodeName.create("Ética")),
      Discipline.create(DisciplineId.create("d-1"), NodeName.create("Álgebra")),
    ];
    const repository: DisciplineRepository = {
      findById: async () => null,
      listByLifecycle: async () => rawDisciplines,
      existsActiveByNormalizedName: async () => false,
      findByTrashBatchId: async () => [],
      save: async () => {},
    };

    const result = await listDisciplines(
      { disciplineRepository: repository },
      { status: "active" },
    );

    expect(result.map((d) => `${d.name}:${d.id}`)).toEqual([
      "Álgebra:d-1",
      "Biologia:d-2",
      "Ética:d-a",
      "Ética:d-b",
      "Física:d-3",
      "Zootecnia:d-5",
    ]);
  });

  it("sorts trashed disciplines by trashedAt descending, then pt-BR name, then id", async () => {
    const batch = TrashBatchId.create("batch-sort");
    const rawDisciplines = [
      Discipline.rehydrate({
        id: DisciplineId.create("id-2"),
        name: NodeName.create("Ética"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T10:00:00Z",
          batchId: batch,
        },
      }),
      Discipline.rehydrate({
        id: DisciplineId.create("id-1"),
        name: NodeName.create("Ética"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T10:00:00Z",
          batchId: batch,
        },
      }),
      Discipline.rehydrate({
        id: DisciplineId.create("id-bio"),
        name: NodeName.create("Biologia"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T10:00:00Z",
          batchId: batch,
        },
      }),
      Discipline.rehydrate({
        id: DisciplineId.create("id-utc"),
        name: NodeName.create("Zootecnia"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T12:00:00Z",
          batchId: batch,
        },
      }),
      Discipline.rehydrate({
        id: DisciplineId.create("id-offset"),
        name: NodeName.create("Álgebra"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T10:00:00-03:00",
          batchId: batch,
        },
      }),
    ];
    const repository: DisciplineRepository = {
      findById: async () => null,
      listByLifecycle: async () => rawDisciplines,
      existsActiveByNormalizedName: async () => false,
      findByTrashBatchId: async () => [],
      save: async () => {},
    };

    const result = await listDisciplines(
      { disciplineRepository: repository },
      { status: "trashed" },
    );

    expect(result.map((d) => d.id)).toEqual([
      "id-offset",
      "id-utc",
      "id-bio",
      "id-1",
      "id-2",
    ]);
  });

  it("performs pure read on list without publishing events or mutating repository output", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    for (const eventType of [
      "discipline.created",
      "discipline.renamed",
      "discipline.trashed",
      "discipline.restored",
    ] as const) {
      h.eventBus.subscribe<KnowledgeDomainEvent>(eventType, (event) => {
        published.push(event);
      });
    }

    const rawOutput = [
      Discipline.create(DisciplineId.create("d-2"), NodeName.create("Zebra")),
      Discipline.create(DisciplineId.create("d-1"), NodeName.create("Alpha")),
    ];
    const originalOrder = rawOutput.map((d) => d.id.value);
    const saveSpy = vi.fn(async () => {});
    const transactionSpy = vi.spyOn(h.transaction, "execute");
    const repository: DisciplineRepository = {
      findById: async () => null,
      listByLifecycle: async () => rawOutput,
      existsActiveByNormalizedName: async () => false,
      findByTrashBatchId: async () => [],
      save: saveSpy,
    };

    const result = await listDisciplines({ disciplineRepository: repository });

    expect(result.map((d) => d.id)).toEqual(["d-1", "d-2"]);
    expect(rawOutput.map((d) => d.id.value)).toEqual(originalOrder);
    expect(saveSpy).not.toHaveBeenCalled();
    expect(transactionSpy).not.toHaveBeenCalled();
    expect(published).toHaveLength(0);
  });

  it("rejects duplicate active names across Unicode NFC and NFD forms on create", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.created", (event) => {
      events.push(event);
    });

    await h.useCases.create({ name: "Matemática" });

    await expectErrorCode(
      h.useCases.create({ name: "Matema\u0301tica" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(events).toHaveLength(1);
  });

  it("rejects duplicate active names after collapsing internal whitespace on create", async () => {
    const h = createHarness();
    await h.useCases.create({ name: "Direito Civil" });

    await expectErrorCode(
      h.useCases.create({ name: "Direito   Civil" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
  });

  it("allows renaming an active discipline to a name currently used by a trashed discipline", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      events.push(event);
    });

    const trashed = await h.useCases.create({ name: "Old Name" });
    await h.useCases.trash({ disciplineId: trashed.id });
    const active = await h.useCases.create({ name: "Current Name" });

    const renamed = await h.useCases.rename({
      disciplineId: active.id,
      name: "Old Name",
    });

    expect(renamed.name).toBe("Old Name");
    expect(events).toEqual([
      {
        type: "discipline.renamed",
        disciplineId: active.id,
        previousName: "Current Name",
        newName: "Old Name",
      },
    ]);
  });

  it("rejects rename on Unicode NFC/NFD collision and after collapsing internal whitespace", async () => {
    const h = createHarness();
    await h.useCases.create({ name: "Matemática" });
    await h.useCases.create({ name: "Direito Civil" });
    const target = await h.useCases.create({ name: "Biology" });

    await expectErrorCode(
      h.useCases.rename({ disciplineId: target.id, name: "Matema\u0301tica" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    await expectErrorCode(
      h.useCases.rename({ disciplineId: target.id, name: "Direito   Civil" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
  });

  it("rejects renaming a trashed discipline without saving or publishing events", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      events.push(event);
    });

    const created = await h.useCases.create({ name: "Archived" });
    await h.useCases.trash({ disciplineId: created.id });

    const saveSpy = vi.spyOn(h.repository, "save");
    await expectErrorCode(
      h.useCases.rename({ disciplineId: created.id, name: "Renamed" }),
      "DISCIPLINE_NOT_ACTIVE",
    );
    expect(saveSpy).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("rolls back and emits zero events when persistence fails during rename", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.renamed", (event) => {
      events.push(event);
    });

    const created = await h.useCases.create({ name: "Original" });
    h.repository.failOnSaveNumber(1);

    await expect(
      h.useCases.rename({ disciplineId: created.id, name: "Updated" }),
    ).rejects.toThrow("Simulated persistence failure");

    expect(h.transaction.rolledBack).toBe(1);
    expect(events).toHaveLength(0);
    const active = await h.useCases.list({ status: "active" });
    expect(active[0]?.name).toBe("Original");
  });

  it("allows multiple trashed disciplines with distinct ids to coexist with the same name", async () => {
    const h = createHarness();

    const first = await h.useCases.create({ name: "Chemistry" });
    const trashedFirst = await h.useCases.trash({ disciplineId: first.id });

    const second = await h.useCases.create({ name: "Chemistry" });
    const trashedSecond = await h.useCases.trash({ disciplineId: second.id });

    expect(trashedFirst.id).not.toBe(trashedSecond.id);
    expect(trashedFirst.trashBatchId).not.toBe(trashedSecond.trashBatchId);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed).toHaveLength(2);
    expect(trashed.every((d) => d.name === "Chemistry")).toBe(true);
  });

  it("rejects trashing an already trashed discipline while preserving original batch id and timestamp", async () => {
    const h = createHarness();
    const events: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.trashed", (event) => {
      events.push(event);
    });

    const created = await h.useCases.create({ name: "Geography" });
    const firstTrash = await h.useCases.trash({ disciplineId: created.id });

    const saveSpy = vi.spyOn(h.repository, "save");
    await expectErrorCode(
      h.useCases.trash({ disciplineId: created.id }),
      "INVALID_LIFECYCLE_TRANSITION",
    );

    expect(saveSpy).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed).toEqual([firstTrash]);
  });

  it("rejects trashing when clock returns an invalid ISO-8601 timestamp", async () => {
    const repository = new InMemoryDisciplineRepository();
    const transaction = new InMemoryKnowledgeTransactionRunner(repository);
    const eventBus = createInProcessEventBus();
    const events: KnowledgeDomainEvent[] = [];
    eventBus.subscribe<KnowledgeDomainEvent>("discipline.trashed", (event) => {
      events.push(event);
    });

    const useCases = createDisciplineUseCases({
      transaction,
      eventBus,
      idGenerator: createSequenceIds("id"),
      clock: createFixedClock("2026-12-23T19:00:00"),
      disciplineRepository: repository,
    });

    const created = await useCases.create({ name: "Astronomy" });
    const saveSpy = vi.spyOn(repository, "save");

    await expectErrorCode(
      useCases.trash({ disciplineId: created.id }),
      "INVALID_TRASH_TIMESTAMP",
    );
    expect(saveSpy).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("publishes discipline.trashed strictly after commit and emits zero events on rollback", async () => {
    const h = createHarness();
    const callOrder: string[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>("discipline.trashed", (event) => {
      expect(h.transaction.committed).toBe(2);
      callOrder.push(`event:${event.type}`);
    });

    const created = await h.useCases.create({ name: "Economics" });
    await h.useCases.trash({ disciplineId: created.id });
    expect(callOrder).toEqual(["event:discipline.trashed"]);

    const second = await h.useCases.create({ name: "Sociology" });
    h.repository.failOnSaveNumber(1);
    await expect(
      h.useCases.trash({ disciplineId: second.id }),
    ).rejects.toThrow("Simulated persistence failure");

    expect(h.transaction.rolledBack).toBe(1);
    expect(callOrder).toEqual(["event:discipline.trashed"]);
  });

  it("rolls back batch restore on Unicode NFC vs NFD conflict against an active discipline", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        published.push(event);
      },
    );

    await h.useCases.create({ name: "Matemática" });
    const sharedBatch = TrashBatchId.create("batch-nfc-active");
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-1"),
        name: NodeName.create("History"),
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
        name: NodeName.create("Matema\u0301tica"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );

    await expectErrorCode(
      h.useCases.restore({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });

  it("rolls back batch restore on Unicode NFC vs NFD conflict within the same trash batch", async () => {
    const h = createHarness();
    const published: KnowledgeDomainEvent[] = [];
    h.eventBus.subscribe<KnowledgeDomainEvent>(
      "discipline.restored",
      (event) => {
        published.push(event);
      },
    );

    const sharedBatch = TrashBatchId.create("batch-nfc-intra");
    await h.repository.save(
      Discipline.rehydrate({
        id: DisciplineId.create("d-1"),
        name: NodeName.create("Matemática"),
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
        name: NodeName.create("Matema\u0301tica"),
        lifecycle: {
          status: "trashed",
          trashedAt: "2026-12-23T18:00:00.000Z",
          batchId: sharedBatch,
        },
      }),
    );

    await expectErrorCode(
      h.useCases.restore({ disciplineId: "d-1" }),
      "DUPLICATE_DISCIPLINE_NAME",
    );
    expect(published).toHaveLength(0);
    const trashed = await h.useCases.list({ status: "trashed" });
    expect(trashed.map((d) => d.id).sort()).toEqual(["d-1", "d-2"]);
  });
});
