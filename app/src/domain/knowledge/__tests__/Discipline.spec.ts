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
  normalizeNodeName,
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

  it("rejects control and invisible format characters before trimming", () => {
    const disallowedSamples = [
      "\n",
      "\t",
      "\r",
      "\u0000",
      "\u007F",
      "\u0085",
      "\u200B",
      "\u200E",
      "\u202A",
      "\u2060",
      "\uFEFF",
      "\u2800",
      "  \tMath  ",
      "Bio\u200Blogy",
      "Physics\n",
      "History\u2800",
    ];

    for (const sample of disallowedSamples) {
      try {
        NodeName.create(sample);
        expect.fail(
          `Expected disallowed node name ${JSON.stringify(sample)} to throw`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe("INVALID_NODE_NAME");
      }
    }
  });

  it("normalizes to NFC and collapses multiple internal whitespace characters", () => {
    const spaced = NodeName.create("  Direito   Civil  ");
    expect(spaced.value).toBe("Direito Civil");
    expect(spaced.normalized).toBe("direito civil");

    const nfc = NodeName.create("Matemática");
    const nfd = NodeName.create("Matema\u0301tica");
    expect(nfd.value).toBe(nfc.value);
    expect(nfd.equalsIgnoreCase(nfc)).toBe(true);

    const accented = NodeName.create("História");
    const unaccented = NodeName.create("Historia");
    expect(accented.equalsIgnoreCase(unaccented)).toBe(false);
  });

  it("rejects empty or whitespace-only names after sanitization", () => {
    for (const emptySample of ["", "   "]) {
      try {
        NodeName.create(emptySample);
        expect.fail(
          `Expected empty node name ${JSON.stringify(emptySample)} to throw`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe("EMPTY_NODE_NAME");
      }
    }
  });

  it("enforces maximum length of 120 Unicode code points", () => {
    expect(NodeName.create("a".repeat(120)).value).toHaveLength(120);
    expect(NodeName.create(`${"a".repeat(119)}📚`).value).toBe(
      `${"a".repeat(119)}📚`,
    );
    expect([...NodeName.create("e\u0301".repeat(120)).value]).toHaveLength(
      120,
    );
    expect(NodeName.create(`   ${"a".repeat(59)}   ${"b".repeat(60)}   `).value).toBe(
      `${"a".repeat(59)} ${"b".repeat(60)}`,
    );

    for (const tooLong of ["a".repeat(121), `${"a".repeat(120)}📚`]) {
      try {
        NodeName.create(tooLong);
        expect.fail("Expected node name exceeding 120 code points to throw");
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe("NODE_NAME_TOO_LONG");
      }
    }
  });

  it("normalizeNodeName collapses internal whitespace and normalizes NFC", () => {
    expect(normalizeNodeName("  Matema\u0301tica   Aplicada  ")).toBe(
      "matemática aplicada",
    );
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

  it("treats renaming to the exact same sanitized name as a no-op", () => {
    const discipline = Discipline.create(
      DisciplineId.create("disc-1"),
      NodeName.create("Math"),
    );
    discipline.pullDomainEvents();

    discipline.rename(NodeName.create("  Math  "));
    expect(discipline.name.value).toBe("Math");
    expect(discipline.pullDomainEvents()).toEqual([]);

    discipline.rename(NodeName.create("math"));
    expect(discipline.name.value).toBe("math");
    expect(discipline.pullDomainEvents()).toEqual([
      {
        type: "discipline.renamed",
        disciplineId: "disc-1",
        previousName: "Math",
        newName: "math",
      },
    ]);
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

  it("accepts valid ISO-8601 trash timestamps with timezone", () => {
    const batchId = TrashBatchId.create("batch-1");
    const validTimestamps: ReadonlyArray<readonly [string, string]> = [
      ["2026-12-23T12:00:00Z", "2026-12-23T12:00:00Z"],
      ["2026-12-23T12:00:00.123Z", "2026-12-23T12:00:00.123Z"],
      [
        "2026-12-23T12:00:00.123456789+00:00",
        "2026-12-23T12:00:00.123456789+00:00",
      ],
      ["2026-12-23T09:00:00-03:00", "2026-12-23T09:00:00-03:00"],
      ["  2026-12-23T12:00:00Z  ", "2026-12-23T12:00:00Z"],
    ];

    for (const [input, expected] of validTimestamps) {
      const state = createTrashedState(input, batchId);
      expect(state.trashedAt).toBe(expected);
      expect(state.batchId.equals(batchId)).toBe(true);
    }
  });

  it("rejects malformed, timezone-less, or calendar-invalid trash timestamps", () => {
    const batchId = TrashBatchId.create("batch-1");
    const invalidTimestamps = [
      "",
      "   ",
      "not-a-date",
      "2026-12-23",
      "2026-12-23T12:00:00",
      "2026-12-23T12:00:00z",
      "2026-02-30T12:00:00Z",
      "2026-13-01T00:00:00Z",
      "2026-12-23T25:00:00Z",
      "2026-12-23T12:00:00+24:00",
      "2026-12-23T12:00:00+03:60",
    ];

    for (const timestamp of invalidTimestamps) {
      try {
        createTrashedState(timestamp, batchId);
        expect.fail(
          `Expected invalid trashedAt ${JSON.stringify(timestamp)} to throw`,
        );
      } catch (error) {
        expect(error).toBeInstanceOf(KnowledgeDomainError);
        expect((error as KnowledgeDomainError).code).toBe(
          "INVALID_TRASH_TIMESTAMP",
        );
      }
    }
  });
});
