import {
  CreateDisciplineDeps,
  CreateDisciplineInput,
  createDiscipline,
} from "./create-discipline";
import { DisciplineDto } from "./discipline-dto";
import {
  ListDisciplinesDeps,
  ListDisciplinesInput,
  listDisciplines,
} from "./list-disciplines";
import {
  RenameDisciplineDeps,
  RenameDisciplineInput,
  renameDiscipline,
} from "./rename-discipline";
import {
  RestoreDisciplineDeps,
  RestoreDisciplineInput,
  restoreDiscipline,
} from "./restore-discipline";
import {
  ListSubjectsDeps,
  ListSubjectsInput,
  listSubjects,
} from "./list-subjects";
import { SubjectDto } from "./subject-dto";
import {
  TrashDisciplineDeps,
  TrashDisciplineInput,
  trashDiscipline,
} from "./trash-discipline";

export type DisciplineUseCasesDeps = CreateDisciplineDeps &
  RenameDisciplineDeps &
  TrashDisciplineDeps &
  RestoreDisciplineDeps &
  ListDisciplinesDeps;

export interface DisciplineUseCases {
  readonly create: (input: CreateDisciplineInput) => Promise<DisciplineDto>;
  readonly rename: (input: RenameDisciplineInput) => Promise<DisciplineDto>;
  readonly trash: (input: TrashDisciplineInput) => Promise<DisciplineDto>;
  readonly restore: (input: RestoreDisciplineInput) => Promise<DisciplineDto>;
  readonly list: (
    input?: ListDisciplinesInput,
  ) => Promise<readonly DisciplineDto[]>;
}

export function createDisciplineUseCases(
  deps: DisciplineUseCasesDeps,
): DisciplineUseCases {
  return {
    create: (input) => createDiscipline(deps, input),
    rename: (input) => renameDiscipline(deps, input),
    trash: (input) => trashDiscipline(deps, input),
    restore: (input) => restoreDiscipline(deps, input),
    list: (input) => listDisciplines(deps, input),
  };
}

export type SubjectUseCasesDeps = ListSubjectsDeps;

export interface SubjectUseCases {
  readonly list: (
    input?: ListSubjectsInput,
  ) => Promise<readonly SubjectDto[]>;
}

export function createSubjectUseCases(
  deps: SubjectUseCasesDeps,
): SubjectUseCases {
  return {
    list: (input) => listSubjects(deps, input),
  };
}

export { createDiscipline } from "./create-discipline";
export type {
  CreateDisciplineDeps,
  CreateDisciplineInput,
} from "./create-discipline";
export { toDisciplineDto } from "./discipline-dto";
export type { DisciplineDto } from "./discipline-dto";
export type { KnowledgeTransactionContext } from "./knowledge-transaction-context";
export { listDisciplines } from "./list-disciplines";
export type {
  ListDisciplinesDeps,
  ListDisciplinesInput,
} from "./list-disciplines";
export { listSubjects } from "./list-subjects";
export type { ListSubjectsDeps, ListSubjectsInput } from "./list-subjects";
export { toSubjectDto } from "./subject-dto";
export type { SubjectDto } from "./subject-dto";
export { renameDiscipline } from "./rename-discipline";
export type {
  RenameDisciplineDeps,
  RenameDisciplineInput,
} from "./rename-discipline";
export { restoreDiscipline } from "./restore-discipline";
export type {
  RestoreDisciplineDeps,
  RestoreDisciplineInput,
} from "./restore-discipline";
export { trashDiscipline } from "./trash-discipline";
export type {
  TrashDisciplineDeps,
  TrashDisciplineInput,
} from "./trash-discipline";
