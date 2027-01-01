import { DisciplineDto, SubjectDto } from "../../application/knowledge";

export type KnowledgeNodeSelection =
  | { readonly kind: "discipline"; readonly id: string }
  | { readonly kind: "subject"; readonly id: string };

export type TrashTreeRoot =
  | {
      readonly kind: "discipline";
      readonly discipline: DisciplineDto;
      readonly children: readonly SubjectDto[];
    }
  | {
      readonly kind: "subject";
      readonly subject: SubjectDto;
      readonly parentDisciplineName: string | null;
    };

const ptBrCollator = new Intl.Collator("pt-BR");

function compareIds(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareByNameAndId(
  a: { readonly name: string; readonly id: string },
  b: { readonly name: string; readonly id: string },
): number {
  return ptBrCollator.compare(a.name, b.name) || compareIds(a.id, b.id);
}

function parseTrashedMs(trashedAt: string | null): number {
  if (!trashedAt) {
    return 0;
  }
  const ms = Date.parse(trashedAt);
  return Number.isNaN(ms) ? 0 : ms;
}

function compareTrashedRoots(a: TrashTreeRoot, b: TrashTreeRoot): number {
  const aItem = a.kind === "discipline" ? a.discipline : a.subject;
  const bItem = b.kind === "discipline" ? b.discipline : b.subject;
  const diff = parseTrashedMs(bItem.trashedAt) - parseTrashedMs(aItem.trashedAt);
  if (diff !== 0) {
    return diff;
  }
  return compareByNameAndId(aItem, bItem);
}

export function countSubjectsByDiscipline(
  subjects: readonly SubjectDto[],
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const subject of subjects) {
    if (subject.status !== "active") {
      continue;
    }
    counts[subject.disciplineId] = (counts[subject.disciplineId] ?? 0) + 1;
  }
  return counts;
}

export function groupSubjectsByDiscipline(
  subjects: readonly SubjectDto[],
): Readonly<Record<string, readonly SubjectDto[]>> {
  const grouped: Record<string, SubjectDto[]> = {};
  for (const subject of subjects) {
    if (subject.status !== "active") {
      continue;
    }
    const list = grouped[subject.disciplineId] ?? [];
    list.push(subject);
    grouped[subject.disciplineId] = list;
  }
  for (const key of Object.keys(grouped)) {
    grouped[key].sort(compareByNameAndId);
  }
  return grouped;
}

export function buildTrashTreeRoots(
  disciplines: readonly DisciplineDto[],
  subjects: readonly SubjectDto[],
  disciplineNamesById: Readonly<Record<string, string>>,
): readonly TrashTreeRoot[] {
  const disciplineBatchByKey = new Map<string, DisciplineDto>();
  const childrenByDisciplineKey = new Map<string, SubjectDto[]>();

  for (const discipline of disciplines) {
    if (discipline.trashBatchId) {
      const key = `${discipline.id}::${discipline.trashBatchId}`;
      disciplineBatchByKey.set(key, discipline);
      childrenByDisciplineKey.set(key, []);
    }
  }

  const standaloneSubjects: TrashTreeRoot[] = [];

  for (const subject of subjects) {
    const batchKey =
      subject.trashBatchId !== null
        ? `${subject.disciplineId}::${subject.trashBatchId}`
        : null;

    if (batchKey && disciplineBatchByKey.has(batchKey)) {
      childrenByDisciplineKey.get(batchKey)?.push(subject);
    } else {
      standaloneSubjects.push({
        kind: "subject",
        subject,
        parentDisciplineName: disciplineNamesById[subject.disciplineId] ?? null,
      });
    }
  }

  const disciplineRoots: TrashTreeRoot[] = disciplines.map((discipline) => {
    const key = discipline.trashBatchId
      ? `${discipline.id}::${discipline.trashBatchId}`
      : "";
    const children = [...(childrenByDisciplineKey.get(key) ?? [])].sort(
      compareByNameAndId,
    );
    return {
      kind: "discipline",
      discipline,
      children,
    };
  });

  return [...disciplineRoots, ...standaloneSubjects].sort(compareTrashedRoots);
}
