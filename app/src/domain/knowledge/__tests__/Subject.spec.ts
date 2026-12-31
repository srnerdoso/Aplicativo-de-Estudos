import { describe, expect, it } from "vitest";
import {
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
  Subject,
  SubjectId,
  TrashBatchId,
  createActiveState,
  createTrashedState,
  isActiveState,
  isTrashedState,
} from "../index";

describe("SubjectId value object", () => {
  it("trims valid identifiers and rejects blank values", () => {
    const id = SubjectId.create("  sub-1  ");
    expect(id.value).toBe("sub-1");
    expect(id.toString()).toBe("sub-1");
    expect(id.equals(SubjectId.create("sub-1"))).toBe(true);
    expect(id.equals(SubjectId.create("sub-2"))).toBe(false);

    for (const blank of ["", "   "]) {
      try {
        SubjectId.create(blank);
        expect.fail("Expected blank SubjectId to throw");
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe("INVALID_IDENTIFIER");
      }
    }
  });
});

describe("Subject aggregate", () => {
  it("creates an active subject with creation event", () => {
    const subject = Subject.create(
      SubjectId.create("sub-1"),
      DisciplineId.create("disc-1"),
      NodeName.create("  Linear Algebra  "),
    );

    expect(subject.id.value).toBe("sub-1");
    expect(subject.disciplineId.value).toBe("disc-1");
    expect(subject.name.value).toBe("Linear Algebra");
    expect(isActiveState(subject.lifecycle)).toBe(true);

    const events = subject.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      type: "subject.created",
      subjectId: "sub-1",
      disciplineId: "disc-1",
      name: "Linear Algebra",
    });
    expect(subject.pullDomainEvents()).toHaveLength(0);
  });

  it("rehydrates without emitting domain events", () => {
    const trashedAt = "2026-12-30T12:00:00.000Z";
    const batchId = TrashBatchId.create("batch-9");
    const subject = Subject.rehydrate({
      id: SubjectId.create("sub-2"),
      disciplineId: DisciplineId.create("disc-1"),
      name: NodeName.create("Relational Algebra"),
      lifecycle: createTrashedState(trashedAt, batchId),
    });

    expect(subject.disciplineId.value).toBe("disc-1");
    expect(isTrashedState(subject.lifecycle)).toBe(true);
    if (isTrashedState(subject.lifecycle)) {
      expect(subject.lifecycle.trashedAt).toBe(trashedAt);
      expect(subject.lifecycle.batchId.equals(batchId)).toBe(true);
    }
    expect(subject.pullDomainEvents()).toHaveLength(0);
  });

  it("renames an active subject, preserves disciplineId, and records rename event", () => {
    const subject = Subject.create(
      SubjectId.create("sub-1"),
      DisciplineId.create("disc-1"),
      NodeName.create("Calculus"),
    );
    subject.pullDomainEvents();

    subject.rename(NodeName.create("Multivariable Calculus"));

    expect(subject.name.value).toBe("Multivariable Calculus");
    expect(subject.disciplineId.value).toBe("disc-1");
    const events = subject.pullDomainEvents();
    expect(events).toEqual([
      {
        type: "subject.renamed",
        subjectId: "sub-1",
        disciplineId: "disc-1",
        previousName: "Calculus",
        newName: "Multivariable Calculus",
      },
    ]);
  });

  it("treats renaming to the exact same sanitized name as a no-op", () => {
    const subject = Subject.create(
      SubjectId.create("sub-1"),
      DisciplineId.create("disc-1"),
      NodeName.create("Álgebra"),
    );
    subject.pullDomainEvents();

    subject.rename(NodeName.create("  A\u0301lgebra  "));
    expect(subject.name.value).toBe("Álgebra");
    expect(subject.pullDomainEvents()).toEqual([]);

    subject.rename(NodeName.create("álgebra"));
    expect(subject.name.value).toBe("álgebra");
    expect(subject.pullDomainEvents()).toEqual([
      {
        type: "subject.renamed",
        subjectId: "sub-1",
        disciplineId: "disc-1",
        previousName: "Álgebra",
        newName: "álgebra",
      },
    ]);
  });

  it("rejects renaming a trashed subject", () => {
    const subject = Subject.rehydrate({
      id: SubjectId.create("sub-1"),
      disciplineId: DisciplineId.create("disc-1"),
      name: NodeName.create("Calculus"),
      lifecycle: createTrashedState(
        "2026-12-30T12:00:00.000Z",
        TrashBatchId.create("batch-1"),
      ),
    });

    try {
      subject.rename(NodeName.create("Calculus"));
      expect.fail("Expected renaming trashed subject to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("SUBJECT_NOT_ACTIVE");
    }
    expect(subject.pullDomainEvents()).toHaveLength(0);
  });

  it("moves to trash and restores with valid transitions, metadata cleanup, and events", () => {
    const subject = Subject.rehydrate({
      id: SubjectId.create("sub-1"),
      disciplineId: DisciplineId.create("disc-1"),
      name: NodeName.create("Optics"),
      lifecycle: createActiveState(),
    });
    const batchId = TrashBatchId.create("batch-42");
    const trashedAt = "2026-12-30T15:30:00-03:00";

    subject.moveToTrash(batchId, trashedAt);
    expect(isTrashedState(subject.lifecycle)).toBe(true);
    expect(subject.disciplineId.value).toBe("disc-1");
    if (isTrashedState(subject.lifecycle)) {
      expect(subject.lifecycle.trashedAt).toBe(trashedAt);
      expect(subject.lifecycle.batchId.equals(batchId)).toBe(true);
    }

    expect(subject.pullDomainEvents()).toEqual([
      {
        type: "subject.trashed",
        subjectId: "sub-1",
        disciplineId: "disc-1",
        batchId: "batch-42",
        trashedAt,
      },
    ]);

    subject.restore();
    expect(isActiveState(subject.lifecycle)).toBe(true);
    expect(subject.disciplineId.value).toBe("disc-1");
    expect(subject.lifecycle).toEqual({ status: "active" });

    expect(subject.pullDomainEvents()).toEqual([
      {
        type: "subject.restored",
        subjectId: "sub-1",
        disciplineId: "disc-1",
        batchId: "batch-42",
      },
    ]);
  });

  it("rejects invalid lifecycle transitions and invalid trash timestamps", () => {
    const active = Subject.create(
      SubjectId.create("sub-1"),
      DisciplineId.create("disc-1"),
      NodeName.create("Thermodynamics"),
    );
    active.pullDomainEvents();

    try {
      active.restore();
      expect.fail("Expected restoring active subject to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_LIFECYCLE_TRANSITION",
      );
    }

    try {
      active.moveToTrash(TrashBatchId.create("batch-1"), "2026-12-30");
      expect.fail("Expected invalid trashedAt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_TRASH_TIMESTAMP",
      );
    }

    const batchId = TrashBatchId.create("batch-1");
    active.moveToTrash(batchId, "2026-12-30T10:00:00Z");
    active.pullDomainEvents();

    try {
      active.moveToTrash(
        TrashBatchId.create("batch-2"),
        "2026-12-30T11:00:00Z",
      );
      expect.fail("Expected trashing already trashed subject to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "INVALID_LIFECYCLE_TRANSITION",
      );
    }
    expect(active.pullDomainEvents()).toHaveLength(0);
  });
});
