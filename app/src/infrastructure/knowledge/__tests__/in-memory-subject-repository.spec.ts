import { describe, expect, it } from "vitest";
import {
  DisciplineId,
  NodeName,
  Subject,
  SubjectId,
  TrashBatchId,
} from "../../../domain/knowledge";
import { InMemorySubjectRepository } from "../index";

function createSubject(
  id: string,
  disciplineId: string,
  name: string,
): Subject {
  return Subject.create(
    SubjectId.create(id),
    DisciplineId.create(disciplineId),
    NodeName.create(name),
  );
}

describe("InMemorySubjectRepository", () => {
  it("saves and retrieves subjects by id", async () => {
    const repo = new InMemorySubjectRepository();
    const subject = createSubject("sub-1", "disc-1", "Algebra");

    await repo.save(subject);
    const found = await repo.findById(SubjectId.create("sub-1"));

    expect(found?.id.value).toBe("sub-1");
    expect(found?.name.value).toBe("Algebra");
    expect(await repo.findById(SubjectId.create("missing"))).toBeNull();
  });

  it("lists subjects by lifecycle and optional disciplineId", async () => {
    const repo = new InMemorySubjectRepository();
    const s1 = createSubject("sub-1", "disc-1", "Algebra");
    const s2 = createSubject("sub-2", "disc-2", "Physics");
    const s3 = createSubject("sub-3", "disc-1", "Geometry");
    s3.moveToTrash(TrashBatchId.create("batch-1"), "2026-01-01T00:00:00Z");

    await repo.save(s1);
    await repo.save(s2);
    await repo.save(s3);

    const allActive = await repo.listByLifecycle("active");
    expect(allActive.map((s) => s.id.value)).toEqual(["sub-1", "sub-2"]);

    const disc1Active = await repo.listByLifecycle(
      "active",
      DisciplineId.create("disc-1"),
    );
    expect(disc1Active.map((s) => s.id.value)).toEqual(["sub-1"]);

    const disc1Trashed = await repo.listByLifecycle(
      "trashed",
      DisciplineId.create("disc-1"),
    );
    expect(disc1Trashed.map((s) => s.id.value)).toEqual(["sub-3"]);
  });

  it("checks active normalized name uniqueness scoped to disciplineId and excludeId", async () => {
    const repo = new InMemorySubjectRepository();
    await repo.save(createSubject("sub-1", "disc-1", "Algebra"));
    const trashed = createSubject("sub-2", "disc-1", "Geometry");
    trashed.moveToTrash(TrashBatchId.create("batch-1"), "2026-01-01T00:00:00Z");
    await repo.save(trashed);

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
        SubjectId.create("sub-1"),
      ),
    ).toBe(false);
    expect(
      await repo.existsActiveByNormalizedName(
        DisciplineId.create("disc-2"),
        "algebra",
      ),
    ).toBe(false);
    expect(
      await repo.existsActiveByNormalizedName(
        DisciplineId.create("disc-1"),
        "geometry",
      ),
    ).toBe(false);
  });

  it("finds trashed subjects by trashBatchId", async () => {
    const repo = new InMemorySubjectRepository();
    const s1 = createSubject("sub-1", "disc-1", "Algebra");
    s1.moveToTrash(TrashBatchId.create("batch-1"), "2026-01-01T00:00:00Z");
    const s2 = createSubject("sub-2", "disc-1", "Geometry");
    s2.moveToTrash(TrashBatchId.create("batch-2"), "2026-01-01T00:00:00Z");

    await repo.save(s1);
    await repo.save(s2);

    const batch1 = await repo.findByTrashBatchId(TrashBatchId.create("batch-1"));
    expect(batch1.map((s) => s.id.value)).toEqual(["sub-1"]);
  });
});
