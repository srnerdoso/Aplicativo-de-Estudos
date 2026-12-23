import { Discipline } from "./Discipline";
import { DisciplineId } from "./discipline-id";
import { KnowledgeDomainError } from "./knowledge-errors";
import { isActiveState, isTrashedState } from "./lifecycle-state";
import { NodeName } from "./node-name";
import { TrashBatchId } from "./trash-batch-id";

export class KnowledgeHierarchyPolicy {
  public static assertUniqueActiveName(
    name: NodeName,
    existingDisciplines: readonly Discipline[],
    excludeId?: DisciplineId,
  ): void {
    const hasConflict = existingDisciplines.some(
      (discipline) =>
        isActiveState(discipline.lifecycle) &&
        !(excludeId && discipline.id.equals(excludeId)) &&
        discipline.name.equalsIgnoreCase(name),
    );

    if (hasConflict) {
      throw new KnowledgeDomainError(
        "DUPLICATE_DISCIPLINE_NAME",
        `An active discipline named "${name.value}" already exists.`,
      );
    }
  }

  public static canCreateDiscipline(
    name: NodeName,
    existingDisciplines: readonly Discipline[],
  ): void {
    KnowledgeHierarchyPolicy.assertUniqueActiveName(name, existingDisciplines);
  }

  public static canRenameDiscipline(
    discipline: Discipline,
    newName: NodeName,
    existingDisciplines: readonly Discipline[],
  ): void {
    if (!isActiveState(discipline.lifecycle)) {
      throw new KnowledgeDomainError(
        "DISCIPLINE_NOT_ACTIVE",
        "Only active disciplines can be renamed.",
      );
    }
    KnowledgeHierarchyPolicy.assertUniqueActiveName(
      newName,
      existingDisciplines,
      discipline.id,
    );
  }

  public static canRestoreDiscipline(
    discipline: Discipline,
    existingDisciplines: readonly Discipline[],
  ): void {
    if (!isTrashedState(discipline.lifecycle)) {
      throw new KnowledgeDomainError(
        "DISCIPLINE_NOT_TRASHED",
        "Only trashed disciplines can be restored.",
      );
    }
    KnowledgeHierarchyPolicy.assertUniqueActiveName(
      discipline.name,
      existingDisciplines,
      discipline.id,
    );
  }

  public static selectActiveForTrash(
    disciplines: readonly Discipline[],
    targetIds: readonly DisciplineId[],
  ): readonly Discipline[] {
    const targetSet = new Set(targetIds.map((id) => id.value));
    return disciplines.filter(
      (discipline) =>
        targetSet.has(discipline.id.value) &&
        isActiveState(discipline.lifecycle),
    );
  }

  public static selectByTrashBatch(
    disciplines: readonly Discipline[],
    batchId: TrashBatchId,
  ): readonly Discipline[] {
    return disciplines.filter(
      (discipline) =>
        isTrashedState(discipline.lifecycle) &&
        discipline.lifecycle.batchId.equals(batchId),
    );
  }
}
