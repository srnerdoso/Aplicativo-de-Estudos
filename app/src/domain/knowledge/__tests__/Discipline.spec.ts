import { describe, expect, it } from "vitest";
import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
  TrashBatchId,
  createActiveState,
  createTrashedState,
  isActiveState,
  isTrashedState,
} from "../index";

describe("Discipline value objects", () => {
  it("trims valid identifiers and rejects blank values", () => {
    const id = DisciplineId.create("  disc-1  ");
    expect(id.value).toBe("disc-1");
    expect(id.toString()).toBe("disc-1");
    expect(id.equals(DisciplineId.create("disc-1"))).toBe(true);

    const batchId = TrashBatchId.create("  batch-1  ");
    expect(batchId.value).toBe("batch-1");

    try {
      DisciplineId.create("   ");
      expect.fail("Expected blank DisciplineId to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("INVALID_IDENTIFIER");
    }

    try {
      TrashBatchId.create("");
      expect.fail("Expected empty TrashBatchId to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("INVALID_IDENTIFIER");
    }
  });

  it("trims node names, normalizes case-insensitively, and rejects empty names", () => {
    const name = NodeName.create("  Linear Algebra  ");
    expect(name.value).toBe("Linear Algebra");
    expect(name.normalized).toBe("linear algebra");
    expect(name.equalsIgnoreCase(NodeName.create("linear algebra"))).toBe(true);
    expect(name.equalsIgnoreCase(NodeName.create("Calculus"))).toBe(false);

    const accented = NodeName.create("História");
    expect(accented.equalsIgnoreCase(NodeName.create("HISTÓRIA"))).toBe(true);

    try {
      NodeName.create("   ");
      expect.fail("Expected empty node name to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("EMPTY_NODE_NAME");
    }
  });
});

describe("Discipline aggregate", () => {
  it("creates an active discipline with creation event", () => {
    const discipline = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("Algorithms"),
    );

    expect(discipline.id.value).toBe("disc-1");
    expect(discipline.name.value).toBe("Algorithms");
    expect(isActiveState(discipline.lifecycle)).toBe(true);

    const events = discipline.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "discipline.created",
      disciplineId: "disc-1",
      name: "Algorithms",
    });
    expect(discipline.pullDomainEvents()).toHaveLength(0);
  });

  it("rehydrates without emitting domain events", () => {
    const trashedAt = "2026-12-23T12:00:00.000Z";
    const batchId = TrashBatchId.create("batch-9");
    const discipline = Discipline.rehydrate({
      id: DisciplineId.create("disc-2"),
      name: NodeName.create("Databases"),
      lifecycle: createTrashedState(trashedAt, batchId),
    });

    expect(isTrashedState(discipline.lifecycle)).toBe(true);
    if (isTrashedState(discipline.lifecycle)) {
      expect(discipline.lifecycle.trashedAt).toBe(trashedAt);
      expect(discipline.lifecycle.batchId.equals(batchId)).toBe(true);
    }
    expect(discipline.pullDomainEvents()).toHaveLength(0);
  });

  it("renames an active discipline and records rename event", () => {
    const discipline = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("Math"),
    );
    discipline.pullDomainEvents();

    discipline.rename(NodeName.create("Discrete Math"));

    expect(discipline.name.value).toBe("Discrete Math");
    const events = discipline.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "discipline.renamed",
      disciplineId: "disc-1",
      previousName: "Math",
      newName: "Discrete Math",
    });
  });

  it("rejects renaming a trashed discipline", () => {
    const discipline = Discipline.rehydrate({
      id: DisciplineId.create("disc-1"),
      name: NodeName.create("Math"),
      lifecycle: createTrashedState(
        "2026-12-23T12:00:00.000Z",
        TrashBatchId.create("batch-1"),
      ),
    });

    try {
      discipline.rename(NodeName.create("Applied Math"));
      expect.fail("Expected renaming trashed discipline to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("DISCIPLINE_NOT_ACTIVE");
    }
  });

  it("moves to trash and restores with valid transitions and events", () => {
    const discipline = Discipline.rehydrate({
      id: DisciplineId.create("disc-1"),
      name: NodeName.create("Physics"),
      lifecycle: createActiveState(),
    });
    const batchId = TrashBatchId.create("batch-42");
    const trashedAt = "2026-12-23T15:30:00.000Z";

    discipline.moveToTrash(batchId, trashedAt);
    expect(isTrashedState(discipline.lifecycle)).toBe(true);

    const trashEvents = discipline.pullDomainEvents();
    expect(trashEvents).toHaveLength(1);
    expect(trashEvents[0]).toMatchObject({
      type: "discipline.trashed",
      disciplineId: "disc-1",
      batchId: "batch-42",
      trashedAt,
    });

    discipline.restore();
    expect(isActiveState(discipline.lifecycle)).toBe(true);

    const restoreEvents = discipline.pullDomainEvents();
    expect(restoreEvents).toHaveLength(1);
    expect(restoreEvents[0]).toMatchObject({
      type: "discipline.restored",
      disciplineId: "disc-1",
      batchId: "batch-42",
    });
  });

  it("rejects invalid lifecycle transitions", () => {
    const active = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("Chemistry"),
    );

    try {
      active.restore();
      expect.fail("Expected restoring active discipline to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_LIFECYCLE_TRANSITION",
      );
    }

    const batchId = TrashBatchId.create("batch-1");
    active.moveToTrash(batchId, "2026-12-23T10:00:00.000Z");

    try {
      active.moveToTrash(batchId, "2026-12-23T11:00:00.000Z");
      expect.fail("Expected trashing already trashed discipline to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_LIFECYCLE_TRANSITION",
      );
    }
  });

  it("rejects empty or whitespace-only trash timestamps", () => {
    const batchId = TrashBatchId.create("batch-1");

    try {
      createTrashedState("", batchId);
      expect.fail("Expected empty trashedAt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_TRASH_TIMESTAMP",
      );
    }

    try {
      createTrashedState("   ", batchId);
      expect.fail("Expected whitespace-only trashedAt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_TRASH_TIMESTAMP",
      );
    }
  });
});
