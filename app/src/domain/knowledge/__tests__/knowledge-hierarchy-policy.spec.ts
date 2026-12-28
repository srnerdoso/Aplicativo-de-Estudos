import { describe, expect, it } from "vitest";
import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  KnowledgeHierarchyPolicy,
  NodeName,
  TrashBatchId,
  createTrashedState,
} from "../index";

describe("KnowledgeHierarchyPolicy", () => {
  it("enforces case-insensitive uniqueness among active disciplines on creation", () => {
    const existing = [
      Discipline.create(DisciplineId.create("disc-1"), NodeName.create("History")),
    ];

    try {
      KnowledgeHierarchyPolicy.canCreateDiscipline(
        NodeName.create("  history  "),
        existing,
      );
      expect.fail("Expected duplicate discipline name on creation to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "DUPLICATE_DISCIPLINE_NAME",
      );
    }

    expect(() =>
      KnowledgeHierarchyPolicy.canCreateDiscipline(
        NodeName.create("Geography"),
        existing,
      ),
    ).not.toThrow();
  });

  it("allows creating a discipline whose name matches a trashed discipline", () => {
    const trashed = Discipline.rehydrate({
      id: DisciplineId.create("disc-1"),
      name: NodeName.create("History"),
      lifecycle: createTrashedState(
        "2026-12-23T09:00:00.000Z",
        TrashBatchId.create("batch-1"),
      ),
    });

    expect(() =>
      KnowledgeHierarchyPolicy.canCreateDiscipline(
        NodeName.create("HISTORY"),
        [trashed],
      ),
    ).not.toThrow();
  });

  it("allows renaming a discipline to its own name with different casing", () => {
    const target = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("biology"),
    );
    const other = Discipline.create(
      DisciplineId.create("disc-2"),
      NodeName.create("Chemistry"),
    );

    expect(() =>
      KnowledgeHierarchyPolicy.canRenameDiscipline(
        target,
        NodeName.create("Biology"),
        [target, other],
      ),
    ).not.toThrow();

    try {
      KnowledgeHierarchyPolicy.canRenameDiscipline(
        target,
        NodeName.create("chemistry"),
        [target, other],
      );
      expect.fail("Expected duplicate name on rename to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "DUPLICATE_DISCIPLINE_NAME",
      );
    }

    const trashed = Discipline.rehydrate({
      id: DisciplineId.create("disc-3"),
      name: NodeName.create("Archived"),
      lifecycle: createTrashedState(
        "2026-12-23T09:00:00.000Z",
        TrashBatchId.create("batch-3"),
      ),
    });

    try {
      KnowledgeHierarchyPolicy.canRenameDiscipline(
        trashed,
        NodeName.create("New Name"),
        [trashed],
      );
      expect.fail("Expected renaming trashed discipline to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe("DISCIPLINE_NOT_ACTIVE");
    }
  });

  it("rejects restoring when an active discipline already uses the same name", () => {
    const active = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("Philosophy"),
    );
    const trashed = Discipline.rehydrate({
      id: DisciplineId.create("disc-2"),
      name: NodeName.create("philosophy"),
      lifecycle: createTrashedState(
        "2026-12-23T09:00:00.000Z",
        TrashBatchId.create("batch-2"),
      ),
    });

    try {
      KnowledgeHierarchyPolicy.canRestoreDiscipline(trashed, [active, trashed]);
      expect.fail("Expected duplicate name on restore to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "DUPLICATE_DISCIPLINE_NAME",
      );
    }

    const distinctTrashed = Discipline.rehydrate({
      id: DisciplineId.create("disc-3"),
      name: NodeName.create("Sociology"),
      lifecycle: createTrashedState(
        "2026-12-23T10:00:00.000Z",
        TrashBatchId.create("batch-3"),
      ),
    });
    expect(() =>
      KnowledgeHierarchyPolicy.canRestoreDiscipline(distinctTrashed, [
        active,
        distinctTrashed,
      ]),
    ).not.toThrow();

    try {
      KnowledgeHierarchyPolicy.canRestoreDiscipline(active, [active]);
      expect.fail("Expected restoring active discipline to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(KnowledgeDomainError);
      expect((error as KnowledgeDomainError).code).toBe(
        "DISCIPLINE_NOT_TRASHED",
      );
    }
  });

  it("selects active disciplines for batch trash and trashed disciplines by batch id", () => {
    const batchA = TrashBatchId.create("batch-a");
    const batchB = TrashBatchId.create("batch-b");

    const activeOne = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("One"),
    );
    const activeTwo = Discipline.create(
      DisciplineId.create("disc-2"),
      NodeName.create("Two"),
    );
    const trashedA = Discipline.rehydrate({
      id: DisciplineId.create("disc-3"),
      name: NodeName.create("Three"),
      lifecycle: createTrashedState("2026-12-23T09:00:00.000Z", batchA),
    });
    const trashedB = Discipline.rehydrate({
      id: DisciplineId.create("disc-4"),
      name: NodeName.create("Four"),
      lifecycle: createTrashedState("2026-12-23T10:00:00.000Z", batchB),
    });

    const all = [activeOne, activeTwo, trashedA, trashedB];

    const selectedForTrash = KnowledgeHierarchyPolicy.selectActiveForTrash(all, [
      DisciplineId.create("disc-1"),
      DisciplineId.create("disc-3"),
    ]);
    expect(selectedForTrash.map((d) => d.id.value)).toEqual(["disc-1"]);

    const selectedForRestore = KnowledgeHierarchyPolicy.selectByTrashBatch(
      all,
      batchA,
    );
    expect(selectedForRestore.map((d) => d.id.value)).toEqual(["disc-3"]);
  });

  it("treats NFC and NFD forms and collapsed whitespace as duplicates among active disciplines", () => {
    const existing = [
      Discipline.create(
        DisciplineId.create("disc-1"),
        NodeName.create("Matemática"),
      ),
      Discipline.create(
        DisciplineId.create("disc-2"),
        NodeName.create("Direito Civil"),
      ),
    ];

    for (const candidate of ["Matema\u0301tica", "Direito   Civil"]) {
      try {
        KnowledgeHierarchyPolicy.canCreateDiscipline(
          NodeName.create(candidate),
          existing,
        );
        expect.fail(
          `Expected duplicate discipline name for ${JSON.stringify(candidate)}`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe(
          "DUPLICATE_DISCIPLINE_NAME",
        );
      }
    }
  });
});
