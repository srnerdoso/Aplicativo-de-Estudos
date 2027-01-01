import { describe, expect, it } from "vitest";
import {
  DisciplineId,
  KnowledgeDomainError,
  LifecycleStatus,
  NodeName,
  Subject,
  SubjectId,
  SubjectRepository,
  TrashBatchId,
} from "../../../domain/knowledge";
import { createSubjectUseCases, listSubjects } from "../index";

class InMemorySubjectRepository implements SubjectRepository {
  private readonly items = new Map<string, Subject>();

  public constructor(seed: readonly Subject[] = []) {
    for (const subject of seed) {
      this.items.set(subject.id.value, subject);
    }
  }

  public async findById(id: SubjectId): Promise<Subject | null> {
    return this.items.get(id.value) ?? null;
  }

  public async listByLifecycle(
    status: LifecycleStatus,
    disciplineId?: DisciplineId,
  ): Promise<readonly Subject[]> {
    return Array.from(this.items.values()).filter((subject) => {
      if (subject.lifecycle.status !== status) {
        return false;
      }
      if (disciplineId && subject.disciplineId.value !== disciplineId.value) {
        return false;
      }
      return true;
    });
  }

  public async existsActiveByNormalizedName(
    disciplineId: DisciplineId,
    normalizedName: string,
    excludeId?: SubjectId,
  ): Promise<boolean> {
    for (const subject of this.items.values()) {
      if (
        subject.lifecycle.status === "active" &&
        subject.disciplineId.value === disciplineId.value &&
        subject.name.normalized === normalizedName &&
        subject.id.value !== excludeId?.value
      ) {
        return true;
      }
    }
    return false;
  }

  public async findByTrashBatchId(
    batchId: TrashBatchId,
  ): Promise<readonly Subject[]> {
    return Array.from(this.items.values()).filter(
      (subject) =>
        subject.lifecycle.status === "trashed" &&
        subject.lifecycle.batchId.value === batchId.value,
    );
  }

  public async save(subject: Subject): Promise<void> {
    this.items.set(subject.id.value, subject);
  }
}

function makeActiveSubject(
  id: string,
  disciplineId: string,
  name: string,
): Subject {
  return Subject.rehydrate({
    id: SubjectId.create(id),
    disciplineId: DisciplineId.create(disciplineId),
    name: NodeName.create(name),
    lifecycle: { status: "active" },
  });
}

function makeTrashedSubject(
  id: string,
  disciplineId: string,
  name: string,
  trashedAt: string,
  batchId = "batch-1",
): Subject {
  return Subject.rehydrate({
    id: SubjectId.create(id),
    disciplineId: DisciplineId.create(disciplineId),
    name: NodeName.create(name),
    lifecycle: {
      status: "trashed",
      trashedAt,
      batchId: TrashBatchId.create(batchId),
    },
  });
}

describe("listSubjects use case", () => {
  it("lists active subjects by default sorted in pt-BR with deterministic id tiebreaker", async () => {
    const repo = new InMemorySubjectRepository([
      makeActiveSubject("s-z", "d1", "Zootecnia"),
      makeActiveSubject("s-e", "d1", "Ética"),
      makeActiveSubject("s-b", "d1", "Biologia"),
      makeActiveSubject("s-a", "d1", "Álgebra"),
      makeActiveSubject("s-h2", "d2", "Cálculo"),
      makeActiveSubject("s-h1", "d1", "Cálculo"),
      makeTrashedSubject("s-t", "d1", "Apagado", "2026-12-30T10:00:00Z"),
    ]);

    const useCases = createSubjectUseCases({ subjectRepository: repo });
    const result = await useCases.list();

    expect(result.map((item) => item.name)).toEqual([
      "Álgebra",
      "Biologia",
      "Cálculo",
      "Cálculo",
      "Ética",
      "Zootecnia",
    ]);
    expect(result.map((item) => item.id)).toEqual([
      "s-a",
      "s-b",
      "s-h1",
      "s-h2",
      "s-e",
      "s-z",
    ]);
    expect(result.every((item) => item.status === "active")).toBe(true);
  });

  it("filters by trimmed disciplineId and status, returning empty array when discipline has no matches", async () => {
    const repo = new InMemorySubjectRepository([
      makeActiveSubject("s1", "d1", "Álgebra"),
      makeTrashedSubject("s2", "d1", "Geometria", "2026-12-30T10:00:00Z"),
      makeActiveSubject("s3", "d2", "Física"),
    ]);

    const activeD1 = await listSubjects(
      { subjectRepository: repo },
      { disciplineId: "  d1  " },
    );
    expect(activeD1.map((item) => item.id)).toEqual(["s1"]);

    const trashedD1 = await listSubjects(
      { subjectRepository: repo },
      { status: "trashed", disciplineId: "d1" },
    );
    expect(trashedD1.map((item) => item.id)).toEqual(["s2"]);

    const missing = await listSubjects(
      { subjectRepository: repo },
      { disciplineId: "d-non-existent" },
    );
    expect(missing).toEqual([]);
  });

  it("sorts trashed subjects by trashedAt descending across timezone offsets with pt-BR + id tiebreaker", async () => {
    const repo = new InMemorySubjectRepository([
      makeTrashedSubject("s-old", "d1", "Antigo", "2026-12-28T10:00:00Z", "b1"),
      makeTrashedSubject(
        "s-tie-b",
        "d1",
        "Zebra",
        "2026-12-29T12:00:00Z",
        "b2",
      ),
      makeTrashedSubject(
        "s-tie-a",
        "d1",
        "Alfa",
        "2026-12-29T09:00:00-03:00",
        "b2",
      ),
      makeTrashedSubject(
        "s-new",
        "d2",
        "Recente",
        "2026-12-30T08:00:00Z",
        "b3",
      ),
      makeActiveSubject("s-act", "d1", "Ativo"),
    ]);

    const result = await listSubjects(
      { subjectRepository: repo },
      { status: "trashed" },
    );

    expect(result.map((item) => item.id)).toEqual([
      "s-new",
      "s-tie-a",
      "s-tie-b",
      "s-old",
    ]);
  });

  it("rejects empty disciplineId and invalid status", async () => {
    const repo = new InMemorySubjectRepository();

    await expect(
      listSubjects({ subjectRepository: repo }, { disciplineId: "   " }),
    ).rejects.toMatchObject({
      code: "INVALID_IDENTIFIER",
    } satisfies Partial<KnowledgeDomainError>);

    await expect(
      listSubjects(
        { subjectRepository: repo },
        { status: "deleted" as unknown as LifecycleStatus },
      ),
    ).rejects.toMatchObject({
      code: "INVALID_LIFECYCLE_TRANSITION",
    } satisfies Partial<KnowledgeDomainError>);
  });
});
