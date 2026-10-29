# Plan 03: BC-01 Knowledge Hierarchy (DAG) & Question Bank Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-01` (Conhecimento e Questões) completo: agregados `Discipline`, `Subject`, `Subtopic`, `KnowledgeHierarchyPolicy` (invariantes `K-01`..`K-07`), agregado `Question`, `QuestionContent`, `QuestionSnapshot` (invariantes `Q-01`..`Q-11`), casos de uso `UC-01`..`UC-10` e repositórios `InMemory` e `Sqlite`.

**Architecture:** Segue DDD Tático com validação determinística do grafo acíclico direcionado (DAG) de pré-requisitos em `KnowledgeHierarchyPolicy` e encapsulamento polimórfico das 4 modalidades de questão (`single_choice`, `multiple_choice`, `true_false`, `open_ended`). `Question.toSnapshot()` congela o estado da questão para tentativas de simulado (Guardrail 4).

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/knowledge/` e `app/src/domain/question/`.
- **Invariantes `K-01`..`K-07`:** Unicidade de nomes entre irmãos ativos (*case-insensitive*), proibição de auto-referência e ciclos no DAG de pré-requisitos, pré-requisitos restritos a nós do mesmo tipo (`discipline`→`discipline`, `subject`→`subject`, `subtopic`→`subtopic`).
- **Invariantes `Q-01`..`Q-11`:** Questões publicadas (`published`) exigem enunciado não vazio, gabarito válido e ao menos 1 classificação temática ativa (`Q-06`); rascunhos (`draft`) não entram em simulados (`Q-08`); edição estrutural incrementa `version` (`Q-09`).

---

## File Structure

- **Create:** `app/src/domain/knowledge/KnowledgeNodes.ts` — Agregados `Discipline`, `Subject`, `Subtopic` e `KnowledgeHierarchyPolicy` (`K-01`..`K-07`).
- **Create:** `app/src/domain/knowledge/IKnowledgeRepository.ts` — Porta de repositório da árvore temática.
- **Create:** `app/src/domain/question/QuestionContent.ts` — Value Objects `QuestionOption`, `QuestionContent` (`single_choice`, `multiple_choice`, `true_false`, `open_ended`) e `QuestionSnapshot` (`Q-01`..`Q-05`, `Q-10`).
- **Create:** `app/src/domain/question/Question.ts` — Agregado Raiz `Question` (`Q-06`..`Q-11`).
- **Create:** `app/src/domain/question/IQuestionRepository.ts` — Porta de repositório do banco de questões.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemoryKnowledgeRepository.ts` — Adaptador `InMemory` com suporte a snapshot transacional.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemoryQuestionRepository.ts` — Adaptador `InMemory` para questões e filtros.
- **Create:** `app/src/infrastructure/persistence/sqlite/SqliteKnowledgeRepository.ts` — Adaptador SQLite para `disciplines`, `subjects`, `subtopics`.
- **Create:** `app/src/infrastructure/persistence/sqlite/SqliteQuestionRepository.ts` — Adaptador SQLite para `questions` e `question_classifications`.
- **Create:** `app/src/application/knowledge/KnowledgeUseCases.ts` — Casos de Uso `UC-01` (Gerenciar Árvore), `UC-02` (Gerenciar Pré-requisitos DAG) e `UC-03` (Consultar Subárvore/Grafo).
- **Create:** `app/src/application/question/QuestionUseCases.ts` — Casos de Uso `UC-04`..`UC-10` (Criar, Editar com Versionamento, Publicar Rascunho, Classificar, Buscar e Clonar).
- **Create:** `app/src/domain/knowledge/__tests__/knowledge-dag.test.ts` — Testes unitários dos invariantes `K-01`..`K-07`.
- **Create:** `app/src/domain/question/__tests__/question-invariants.test.ts` — Testes unitários dos invariantes `Q-01`..`Q-11`.
- **Create:** `app/src/application/question/__tests__/bc01-usecases.test.ts` — Testes integrados dos Casos de Uso `UC-01`..`UC-10` com `InMemoryUnitOfWork`.

---

### Task 1: Knowledge Hierarchy Aggregates & Acyclic Prerequisite DAG Policy (`K-01`..`K-07`)

**Files:**
- Create: `app/src/domain/knowledge/KnowledgeNodes.ts`
- Create: `app/src/domain/knowledge/IKnowledgeRepository.ts`
- Test: `app/src/domain/knowledge/__tests__/knowledge-dag.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `InvariantViolationException`, `KnowledgeNodeRef`, `LifecycleState`, `SyncMetadata` de `app/src/domain/shared/`.
- Produces: `Discipline`, `Subject`, `Subtopic`, `KnowledgeHierarchyPolicy`, `IKnowledgeRepository`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/knowledge/__tests__/knowledge-dag.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { SyncMetadata } from '../../shared/SyncMetadata';
import {
  Discipline,
  KnowledgeHierarchyPolicy,
  Subject,
  Subtopic,
} from '../KnowledgeNodes';

const meta = () =>
  SyncMetadata.createInitial('01700000000000-0000-dev1', 'hash-1', '2026-10-29T10:00:00.000Z');

describe('BC-01 Knowledge Hierarchy & DAG Policy (K-01..K-07)', () => {
  it('enforces K-01 and K-02: non-empty name and case-insensitive uniqueness among active siblings', () => {
    expect(() => Discipline.create('d-1', '   ', '', meta())).toThrow(/K-01/);

    const d1 = Discipline.create('d-1', 'Direito Constitucional', '', meta());
    expect(() =>
      KnowledgeHierarchyPolicy.assertUniqueSiblingName('  direito constitucional ', [d1]),
    ).toThrow(/K-02/);
  });

  it('enforces K-04 and K-05: prohibits self-prerequisite and cyclic dependencies in DAG', () => {
    const s1 = Subject.create('s-1', 'd-1', 'Cálculo I', '', [], meta());
    const s2 = Subject.create('s-2', 'd-1', 'Cálculo II', '', ['s-1'], meta());
    const s3 = Subject.create('s-3', 'd-1', 'Equações Diferenciais', '', ['s-2'], meta());

    expect(() =>
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('s-1', ['s-1'], [s1, s2, s3]),
    ).toThrow(/K-04/);

    // Adding s-3 as prerequisite of s-1 creates cycle: s-1 -> s-3 -> s-2 -> s-1
    expect(() =>
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('s-1', ['s-3'], [s1, s2, s3]),
    ).toThrow(/K-05/);
  });

  it('enforces K-07: subtopic tree maximum nesting depth of 4 levels', () => {
    const st1 = Subtopic.create('st-1', 's-1', null, 'Nível 1', '', [], meta());
    const st2 = Subtopic.create('st-2', 's-1', 'st-1', 'Nível 2', '', [], meta());
    const st3 = Subtopic.create('st-3', 's-1', 'st-2', 'Nível 3', '', [], meta());
    const st4 = Subtopic.create('st-4', 's-1', 'st-3', 'Nível 4', '', [], meta());

    expect(() =>
      KnowledgeHierarchyPolicy.assertSubtopicDepthAllowed('st-4', [st1, st2, st3, st4]),
    ).toThrow(/K-07/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/knowledge/__tests__/knowledge-dag.test.ts`  
Expected: FAIL com `Cannot find module '../KnowledgeNodes'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/knowledge/KnowledgeNodes.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export interface NamedKnowledgeNode {
  readonly id: string;
  readonly name: string;
  readonly prerequisiteIds: ReadonlyArray<string>;
  readonly lifecycle: LifecycleState;
}

export class Discipline extends AggregateRoot<string> implements NamedKnowledgeNode {
  private constructor(
    id: string,
    private _name: string,
    private _description: string,
    private _prerequisiteIds: string[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static create(
    id: string,
    name: string,
    description: string,
    syncMetadata: SyncMetadata,
    prerequisiteIds: string[] = [],
  ): Discipline {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 160) {
      throw new InvariantViolationException('K-01', 'Discipline name must be 1..160 characters');
    }
    if (prerequisiteIds.includes(id)) {
      throw new InvariantViolationException('K-04', 'Discipline cannot be a prerequisite of itself');
    }
    const disc = new Discipline(
      id,
      trimmed,
      description.trim(),
      [...new Set(prerequisiteIds)],
      LifecycleState.active(),
      syncMetadata,
    );
    disc.addDomainEvent({
      eventId: `evt-disc-${id}`,
      eventName: 'DisciplineCreated',
      aggregateId: id,
      occurredAt: syncMetadata.updatedAt,
    });
    return disc;
  }

  public rename(newName: string, nextSync: SyncMetadata): void {
    const trimmed = newName.trim();
    if (!trimmed || trimmed.length > 160) {
      throw new InvariantViolationException('K-01', 'Discipline name must be 1..160 characters');
    }
    this._name = trimmed;
    this._syncMetadata = nextSync;
  }

  public setPrerequisites(prerequisiteIds: string[], nextSync: SyncMetadata): void {
    if (prerequisiteIds.includes(this.id)) {
      throw new InvariantViolationException('K-04', 'Self-prerequisite is prohibited');
    }
    this._prerequisiteIds = [...new Set(prerequisiteIds)];
    this._syncMetadata = nextSync;
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;
  }

  public restoreFromTrash(nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.restore();
    this._syncMetadata = nextSync;
  }

  get name(): string {
    return this._name;
  }
  get description(): string {
    return this._description;
  }
  get prerequisiteIds(): ReadonlyArray<string> {
    return this._prerequisiteIds;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export class Subject extends AggregateRoot<string> implements NamedKnowledgeNode {
  private constructor(
    id: string,
    public readonly disciplineId: string,
    private _name: string,
    private _description: string,
    private _prerequisiteIds: string[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static create(
    id: string,
    disciplineId: string,
    name: string,
    description: string,
    prerequisiteIds: string[],
    syncMetadata: SyncMetadata,
  ): Subject {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 160) {
      throw new InvariantViolationException('K-01', 'Subject name must be 1..160 characters');
    }
    if (!disciplineId.trim()) {
      throw new InvariantViolationException('K-03', 'Subject requires a valid parent disciplineId');
    }
    if (prerequisiteIds.includes(id)) {
      throw new InvariantViolationException('K-04', 'Subject cannot be a prerequisite of itself');
    }
    return new Subject(
      id,
      disciplineId,
      trimmed,
      description.trim(),
      [...new Set(prerequisiteIds)],
      LifecycleState.active(),
      syncMetadata,
    );
  }

  public setPrerequisites(prerequisiteIds: string[], nextSync: SyncMetadata): void {
    if (prerequisiteIds.includes(this.id)) {
      throw new InvariantViolationException('K-04', 'Self-prerequisite is prohibited');
    }
    this._prerequisiteIds = [...new Set(prerequisiteIds)];
    this._syncMetadata = nextSync;
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;
  }

  get name(): string {
    return this._name;
  }
  get description(): string {
    return this._description;
  }
  get prerequisiteIds(): ReadonlyArray<string> {
    return this._prerequisiteIds;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export class Subtopic extends AggregateRoot<string> implements NamedKnowledgeNode {
  private constructor(
    id: string,
    public readonly subjectId: string,
    public readonly parentSubtopicId: string | null,
    private _name: string,
    private _description: string,
    private _prerequisiteIds: string[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static create(
    id: string,
    subjectId: string,
    parentSubtopicId: string | null,
    name: string,
    description: string,
    prerequisiteIds: string[],
    syncMetadata: SyncMetadata,
  ): Subtopic {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 160) {
      throw new InvariantViolationException('K-01', 'Subtopic name must be 1..160 characters');
    }
    if (!subjectId.trim()) {
      throw new InvariantViolationException('K-03', 'Subtopic requires a valid subjectId');
    }
    if (parentSubtopicId === id || prerequisiteIds.includes(id)) {
      throw new InvariantViolationException('K-04', 'Subtopic cannot reference itself');
    }
    return new Subtopic(
      id,
      subjectId,
      parentSubtopicId,
      trimmed,
      description.trim(),
      [...new Set(prerequisiteIds)],
      LifecycleState.active(),
      syncMetadata,
    );
  }

  get name(): string {
    return this._name;
  }
  get description(): string {
    return this._description;
  }
  get prerequisiteIds(): ReadonlyArray<string> {
    return this._prerequisiteIds;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export class KnowledgeHierarchyPolicy {
  public static readonly MAX_SUBTOPIC_DEPTH = 4;

  public static assertUniqueSiblingName(
    candidateName: string,
    siblings: ReadonlyArray<NamedKnowledgeNode>,
    excludeId?: string,
  ): void {
    const normalized = candidateName.trim().toLocaleLowerCase();
    const collision = siblings.some(
      (s) =>
        s.id !== excludeId &&
        s.lifecycle.isActive() &&
        s.name.trim().toLocaleLowerCase() === normalized,
    );
    if (collision) {
      throw new InvariantViolationException(
        'K-02',
        `Duplicate sibling name "${candidateName.trim()}" in the same parent scope`,
      );
    }
  }

  public static assertAcyclicPrerequisites(
    targetNodeId: string,
    proposedPrerequisiteIds: ReadonlyArray<string>,
    allNodesInScope: ReadonlyArray<NamedKnowledgeNode>,
  ): void {
    if (proposedPrerequisiteIds.includes(targetNodeId)) {
      throw new InvariantViolationException(
        'K-04',
        `Node ${targetNodeId} cannot declare itself as a prerequisite`,
      );
    }

    const adjacency = new Map<string, ReadonlyArray<string>>();
    for (const node of allNodesInScope) {
      if (node.lifecycle.isActive()) {
        adjacency.set(node.id, node.prerequisiteIds);
      }
    }
    adjacency.set(targetNodeId, proposedPrerequisiteIds);

    const visited = new Set<string>();
    const inStack = new Set<string>();

    const dfs = (currentId: string): boolean => {
      if (inStack.has(currentId)) return true;
      if (visited.has(currentId)) return false;

      visited.add(currentId);
      inStack.add(currentId);

      const neighbors = adjacency.get(currentId) ?? [];
      for (const nextId of neighbors) {
        if (dfs(nextId)) return true;
      }

      inStack.delete(currentId);
      return false;
    };

    for (const nodeId of adjacency.keys()) {
      if (dfs(nodeId)) {
        throw new InvariantViolationException(
          'K-05',
          `Prerequisite cycle detected involving node ${targetNodeId}`,
        );
      }
    }
  }

  public static assertSubtopicDepthAllowed(
    parentSubtopicId: string | null,
    existingSubtopics: ReadonlyArray<Subtopic>,
  ): void {
    if (parentSubtopicId === null) return;
    const byId = new Map(existingSubtopics.map((st) => [st.id, st]));
    let depth = 1; // new child
    let cursor: string | null = parentSubtopicId;

    while (cursor !== null) {
      depth += 1;
      if (depth > KnowledgeHierarchyPolicy.MAX_SUBTOPIC_DEPTH) {
        throw new InvariantViolationException(
          'K-07',
          `Subtopic hierarchy exceeds maximum depth of ${KnowledgeHierarchyPolicy.MAX_SUBTOPIC_DEPTH}`,
        );
      }
      const parent = byId.get(cursor);
      cursor = parent ? parent.parentSubtopicId : null;
    }
  }
}
```

Criar `app/src/domain/knowledge/IKnowledgeRepository.ts`:

```typescript
import { Discipline, Subject, Subtopic } from './KnowledgeNodes';

export interface IKnowledgeRepository {
  saveDiscipline(discipline: Discipline, txId?: string | null): Promise<void>;
  findDisciplineById(id: string): Promise<Discipline | null>;
  listDisciplines(includeTrashed?: boolean): Promise<Discipline[]>;

  saveSubject(subject: Subject, txId?: string | null): Promise<void>;
  findSubjectById(id: string): Promise<Subject | null>;
  listSubjectsByDiscipline(disciplineId: string, includeTrashed?: boolean): Promise<Subject[]>;

  saveSubtopic(subtopic: Subtopic, txId?: string | null): Promise<void>;
  findSubtopicById(id: string): Promise<Subtopic | null>;
  listSubtopicsBySubject(subjectId: string, includeTrashed?: boolean): Promise<Subtopic[]>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/knowledge/__tests__/knowledge-dag.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/knowledge/
git commit -m "feat(bc01): implement Discipline, Subject, Subtopic and DAG KnowledgeHierarchyPolicy (K-01..K-07)"
```

---

### Task 2: Question Aggregate, Polymorphic `QuestionContent` & Immutable `QuestionSnapshot` (`Q-01`..`Q-11`)

**Files:**
- Create: `app/src/domain/question/QuestionContent.ts`
- Create: `app/src/domain/question/Question.ts`
- Create: `app/src/domain/question/IQuestionRepository.ts`
- Test: `app/src/domain/question/__tests__/question-invariants.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `ValueObject`, `InvariantViolationException`, `DifficultyLevel`, `KnowledgeNodeRef`, `LifecycleState`, `SyncMetadata` de `app/src/domain/shared/`.
- Produces: `QuestionContent`, `QuestionSnapshot`, `Question`, `IQuestionRepository`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/question/__tests__/question-invariants.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../Question';
import { QuestionContent } from '../QuestionContent';

const meta = (rev = '01700000000000-0000-dev1') =>
  SyncMetadata.createInitial(rev, 'hash-q', '2026-10-29T10:00:00.000Z');

describe('BC-01 Question Aggregate & Content Invariants (Q-01..Q-11)', () => {
  it('enforces Q-02: single_choice requires at least 2 options and exactly 1 correct option', () => {
    expect(() =>
      QuestionContent.singleChoice('Qual é a capital do Brasil?', 'Comentário', [
        { id: 'opt-1', text: 'Brasília', isCorrect: true },
      ]),
    ).toThrow(/Q-02/);

    expect(() =>
      QuestionContent.singleChoice('Qual é a capital do Brasil?', 'Comentário', [
        { id: 'opt-1', text: 'Brasília', isCorrect: true },
        { id: 'opt-2', text: 'Rio de Janeiro', isCorrect: true },
      ]),
    ).toThrow(/Q-02/);
  });

  it('enforces Q-06 and Q-08: published questions require >= 1 classification; drafts can omit classifications', () => {
    const content = QuestionContent.trueFalse('O STF é o guardião da CF.', 'Art. 102 CF', true);

    expect(() =>
      Question.createPublished({
        id: 'q-1',
        difficulty: 'medium',
        originKind: 'manual',
        content,
        classifications: [], // violation of Q-06
        syncMetadata: meta(),
      }),
    ).toThrow(/Q-06/);

    const draft = Question.createDraft({
      id: 'q-draft',
      difficulty: 'medium',
      originKind: 'ai_staged',
      content,
      classifications: [],
      syncMetadata: meta(),
    });
    expect(draft.publicationStatus).toBe('draft');
    expect(draft.isEligibleForSimulation()).toBe(false);
  });

  it('enforces Q-09 and Q-10: increments version on content edit and produces immutable QuestionSnapshot', () => {
    const contentV1 = QuestionContent.singleChoice('Enunciado V1', 'Gabarito V1', [
      { id: 'a', text: 'Opção A', isCorrect: true },
      { id: 'b', text: 'Opção B', isCorrect: false },
    ]);
    const q = Question.createPublished({
      id: 'q-10',
      difficulty: 'hard',
      originKind: 'manual',
      content: contentV1,
      classifications: [KnowledgeNodeRef.create('discipline', 'd-1')],
      syncMetadata: meta('01700000000000-0000-dev1'),
    });

    const snapshotV1 = q.toSnapshot();
    expect(snapshotV1.questionVersion).toBe(1);

    const contentV2 = QuestionContent.singleChoice('Enunciado V2 Editado', 'Gabarito V2', [
      { id: 'a', text: 'Opção A', isCorrect: false },
      { id: 'b', text: 'Opção B Corrigida', isCorrect: true },
    ]);
    q.updateContent(contentV2, meta('01700000001000-0000-dev1'));

    expect(q.version).toBe(2);
    // Snapshot V1 remains 100% immutable (Guardrail 4 / Q-10)
    expect(snapshotV1.questionVersion).toBe(1);
    expect(snapshotV1.statement).toBe('Enunciado V1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/question/__tests__/question-invariants.test.ts`  
Expected: FAIL com `Cannot find module '../Question'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/question/QuestionContent.ts`:

```typescript
import { DifficultyLevel } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

export type QuestionType = 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';

export interface QuestionOption {
  readonly id: string;
  readonly text: string;
  readonly isCorrect: boolean;
}

export interface QuestionContentProps extends Record<string, unknown> {
  readonly questionType: QuestionType;
  readonly statement: string;
  readonly explanation: string;
  readonly options: ReadonlyArray<QuestionOption>;
  readonly correctBoolean: boolean | null;
  readonly referenceAnswer: string | null;
}

export interface QuestionSnapshot {
  readonly questionId: string;
  readonly questionVersion: number;
  readonly questionType: QuestionType;
  readonly difficulty: DifficultyLevel;
  readonly statement: string;
  readonly explanation: string;
  readonly options: ReadonlyArray<QuestionOption>;
  readonly correctBoolean: boolean | null;
  readonly referenceAnswer: string | null;
  readonly classificationKeys: ReadonlyArray<string>;
}

export class QuestionContent extends ValueObject<QuestionContentProps> {
  private constructor(props: QuestionContentProps) {
    if (!props.statement || !props.statement.trim()) {
      throw new InvariantViolationException('Q-01', 'Question statement cannot be empty');
    }
    super({
      ...props,
      statement: props.statement.trim(),
      explanation: props.explanation.trim(),
      options: Object.freeze(props.options.map((o) => Object.freeze({ ...o }))),
    });
  }

  public static singleChoice(
    statement: string,
    explanation: string,
    options: ReadonlyArray<QuestionOption>,
  ): QuestionContent {
    if (options.length < 2) {
      throw new InvariantViolationException('Q-02', 'single_choice requires at least 2 options');
    }
    const correctCount = options.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      throw new InvariantViolationException(
        'Q-02',
        'single_choice requires exactly 1 correct option',
      );
    }
    return new QuestionContent({
      questionType: 'single_choice',
      statement,
      explanation,
      options,
      correctBoolean: null,
      referenceAnswer: null,
    });
  }

  public static multipleChoice(
    statement: string,
    explanation: string,
    options: ReadonlyArray<QuestionOption>,
  ): QuestionContent {
    if (options.length < 2) {
      throw new InvariantViolationException('Q-03', 'multiple_choice requires at least 2 options');
    }
    const correctCount = options.filter((o) => o.isCorrect).length;
    if (correctCount < 1) {
      throw new InvariantViolationException(
        'Q-03',
        'multiple_choice requires at least 1 correct option',
      );
    }
    return new QuestionContent({
      questionType: 'multiple_choice',
      statement,
      explanation,
      options,
      correctBoolean: null,
      referenceAnswer: null,
    });
  }

  public static trueFalse(
    statement: string,
    explanation: string,
    correctBoolean: boolean,
  ): QuestionContent {
    return new QuestionContent({
      questionType: 'true_false',
      statement,
      explanation,
      options: [],
      correctBoolean,
      referenceAnswer: null,
    });
  }

  public static openEnded(
    statement: string,
    explanation: string,
    referenceAnswer: string,
  ): QuestionContent {
    if (!referenceAnswer || !referenceAnswer.trim()) {
      throw new InvariantViolationException(
        'Q-04',
        'open_ended requires a non-empty referenceAnswer',
      );
    }
    return new QuestionContent({
      questionType: 'open_ended',
      statement,
      explanation,
      options: [],
      correctBoolean: null,
      referenceAnswer: referenceAnswer.trim(),
    });
  }

  public computeExactFingerprint(): string {
    const normalized = this.props.statement
      .toLocaleLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    return `${this.props.questionType}:${normalized}`;
  }

  get questionType(): QuestionType {
    return this.props.questionType;
  }
  get statement(): string {
    return this.props.statement;
  }
  get explanation(): string {
    return this.props.explanation;
  }
  get options(): ReadonlyArray<QuestionOption> {
    return this.props.options;
  }
  get correctBoolean(): boolean | null {
    return this.props.correctBoolean;
  }
  get referenceAnswer(): string | null {
    return this.props.referenceAnswer;
  }
}
```

Criar `app/src/domain/question/Question.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { DifficultyLevel, DifficultyLevelVo } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import { QuestionContent, QuestionSnapshot } from './QuestionContent';

export type PublicationStatus = 'draft' | 'published';
export type QuestionOriginKind = 'manual' | 'imported' | 'ai_staged';

export interface CreateQuestionInput {
  id: string;
  difficulty: DifficultyLevel;
  originKind: QuestionOriginKind;
  content: QuestionContent;
  classifications: ReadonlyArray<KnowledgeNodeRef>;
  syncMetadata: SyncMetadata;
}

export class Question extends AggregateRoot<string> {
  private constructor(
    id: string,
    private _version: number,
    private _difficulty: DifficultyLevelVo,
    private _publicationStatus: PublicationStatus,
    public readonly originKind: QuestionOriginKind,
    private _content: QuestionContent,
    private _classifications: KnowledgeNodeRef[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static createPublished(input: CreateQuestionInput): Question {
    if (input.classifications.length === 0) {
      throw new InvariantViolationException(
        'Q-06',
        'Published question must have at least 1 thematic classification',
      );
    }
    return new Question(
      input.id,
      1,
      DifficultyLevelVo.from(input.difficulty),
      'published',
      input.originKind,
      input.content,
      [...input.classifications],
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  public static createDraft(input: CreateQuestionInput): Question {
    return new Question(
      input.id,
      1,
      DifficultyLevelVo.from(input.difficulty),
      'draft',
      input.originKind,
      input.content,
      [...input.classifications],
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  public publish(classifications: ReadonlyArray<KnowledgeNodeRef>, nextSync: SyncMetadata): void {
    if (classifications.length === 0) {
      throw new InvariantViolationException(
        'Q-06',
        'Cannot publish a question without at least 1 thematic classification',
      );
    }
    this._classifications = [...classifications];
    this._publicationStatus = 'published';
    this._syncMetadata = nextSync;
  }

  public updateContent(newContent: QuestionContent, nextSync: SyncMetadata): void {
    this._content = newContent;
    this._version += 1;
    this._syncMetadata = nextSync;
  }

  public isEligibleForSimulation(): boolean {
    return this._publicationStatus === 'published' && this._lifecycle.isActive();
  }

  public toSnapshot(): QuestionSnapshot {
    return Object.freeze({
      questionId: this.id,
      questionVersion: this._version,
      questionType: this._content.questionType,
      difficulty: this._difficulty.level,
      statement: this._content.statement,
      explanation: this._content.explanation,
      options: Object.freeze(this._content.options.map((o) => Object.freeze({ ...o }))),
      correctBoolean: this._content.correctBoolean,
      referenceAnswer: this._content.referenceAnswer,
      classificationKeys: Object.freeze(this._classifications.map((c) => c.toKey())),
    });
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;
  }

  get version(): number {
    return this._version;
  }
  get difficulty(): DifficultyLevel {
    return this._difficulty.level;
  }
  get publicationStatus(): PublicationStatus {
    return this._publicationStatus;
  }
  get content(): QuestionContent {
    return this._content;
  }
  get classifications(): ReadonlyArray<KnowledgeNodeRef> {
    return this._classifications;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}
```

Criar `app/src/domain/question/IQuestionRepository.ts`:

```typescript
import { DifficultyLevel } from '../shared/DifficultyLevel';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { Question } from './Question';
import { QuestionType } from './QuestionContent';

export interface QuestionFilter {
  nodeRefs?: ReadonlyArray<KnowledgeNodeRef>;
  difficulties?: ReadonlyArray<DifficultyLevel>;
  questionTypes?: ReadonlyArray<QuestionType>;
  onlyEligibleForSimulation?: boolean;
}

export interface IQuestionRepository {
  save(question: Question, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Question | null>;
  listByFilter(filter?: QuestionFilter): Promise<Question[]>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/question/__tests__/question-invariants.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/question/
git commit -m "feat(bc01): implement Question aggregate, QuestionContent and immutable QuestionSnapshot (Q-01..Q-11)"
```

---

### Task 3: Repositories (`InMemory` & `Sqlite`) & Use Cases `UC-01`..`UC-10`

**Files:**
- Create: `app/src/infrastructure/persistence/in-memory/InMemoryKnowledgeRepository.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemoryQuestionRepository.ts`
- Create: `app/src/application/knowledge/KnowledgeUseCases.ts`
- Create: `app/src/application/question/QuestionUseCases.ts`
- Test: `app/src/application/question/__tests__/bc01-usecases.test.ts`

**Interfaces:**
- Consumes: `IKnowledgeRepository`, `IQuestionRepository`, `IUnitOfWork`, `HybridLogicalClock`.
- Produces: `InMemoryKnowledgeRepository`, `InMemoryQuestionRepository`, `KnowledgeApplicationService` (`UC-01`..`UC-03`), `QuestionApplicationService` (`UC-04`..`UC-10`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/question/__tests__/bc01-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { QuestionContent } from '../../../domain/question/QuestionContent';
import { InMemoryKnowledgeRepository } from '../../../infrastructure/persistence/in-memory/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { KnowledgeApplicationService } from '../../knowledge/KnowledgeUseCases';
import { QuestionApplicationService } from '../QuestionUseCases';

describe('BC-01 Use Cases UC-01..UC-10', () => {
  it('creates discipline, subjects with DAG validation and publishes/versions questions atomically', async () => {
    const bus = new InProcessEventBus();
    const knowledgeRepo = new InMemoryKnowledgeRepository();
    const questionRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(bus, [knowledgeRepo, questionRepo]);
    const clock = new HybridLogicalClock('dev-test');

    const knowledgeApp = new KnowledgeApplicationService(uow, knowledgeRepo, clock);
    const questionApp = new QuestionApplicationService(uow, questionRepo, clock);

    // UC-01: Create Discipline & Subjects
    const d1 = await knowledgeApp.createDiscipline({
      id: 'd-1',
      name: 'Direito Administrativo',
      description: 'Atos e Poderes',
    });
    const s1 = await knowledgeApp.createSubject({
      id: 's-1',
      disciplineId: d1.id,
      name: 'Atos Administrativos',
      description: '',
      prerequisiteIds: [],
    });
    const s2 = await knowledgeApp.createSubject({
      id: 's-2',
      disciplineId: d1.id,
      name: 'Anulação e Revogação',
      description: '',
      prerequisiteIds: [s1.id],
    });

    // UC-02: Reject cycle s1 -> s2
    await expect(
      knowledgeApp.updateSubjectPrerequisites(s1.id, [s2.id]),
    ).rejects.toThrow(/K-05/);

    // UC-04 & UC-05: Create and Edit Question
    const q = await questionApp.createPublishedQuestion({
      id: 'q-100',
      difficulty: 'medium',
      content: QuestionContent.trueFalse('A revogação incide sobre atos ilegais.', 'Súmula 473 STF', false),
      classifications: [KnowledgeNodeRef.create('subject', s2.id)],
    });

    expect(q.version).toBe(1);

    const updated = await questionApp.editQuestionContent(
      q.id,
      QuestionContent.trueFalse('A anulação incide sobre atos ilegais.', 'Súmula 473 STF', true),
    );
    expect(updated.version).toBe(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/question/__tests__/bc01-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../../../infrastructure/persistence/in-memory/InMemoryKnowledgeRepository'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/infrastructure/persistence/in-memory/InMemoryKnowledgeRepository.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import { IKnowledgeRepository } from '../../../domain/knowledge/IKnowledgeRepository';
import { Discipline, Subject, Subtopic } from '../../../domain/knowledge/KnowledgeNodes';

export class InMemoryKnowledgeRepository implements IKnowledgeRepository, SnapshotableRepository {
  private disciplines = new Map<string, Discipline>();
  private subjects = new Map<string, Subject>();
  private subtopics = new Map<string, Subtopic>();

  createSnapshot(): unknown {
    return {
      disciplines: new Map(this.disciplines),
      subjects: new Map(this.subjects),
      subtopics: new Map(this.subtopics),
    };
  }

  restoreSnapshot(snapshot: unknown): void {
    const snap = snapshot as {
      disciplines: Map<string, Discipline>;
      subjects: Map<string, Subject>;
      subtopics: Map<string, Subtopic>;
    };
    this.disciplines = new Map(snap.disciplines);
    this.subjects = new Map(snap.subjects);
    this.subtopics = new Map(snap.subtopics);
  }

  async saveDiscipline(discipline: Discipline): Promise<void> {
    this.disciplines.set(discipline.id, discipline);
  }
  async findDisciplineById(id: string): Promise<Discipline | null> {
    return this.disciplines.get(id) ?? null;
  }
  async listDisciplines(includeTrashed = false): Promise<Discipline[]> {
    return [...this.disciplines.values()].filter(
      (d) => includeTrashed || d.lifecycle.isActive(),
    );
  }

  async saveSubject(subject: Subject): Promise<void> {
    this.subjects.set(subject.id, subject);
  }
  async findSubjectById(id: string): Promise<Subject | null> {
    return this.subjects.get(id) ?? null;
  }
  async listSubjectsByDiscipline(disciplineId: string, includeTrashed = false): Promise<Subject[]> {
    return [...this.subjects.values()].filter(
      (s) => s.disciplineId === disciplineId && (includeTrashed || s.lifecycle.isActive()),
    );
  }

  async saveSubtopic(subtopic: Subtopic): Promise<void> {
    this.subtopics.set(subtopic.id, subtopic);
  }
  async findSubtopicById(id: string): Promise<Subtopic | null> {
    return this.subtopics.get(id) ?? null;
  }
  async listSubtopicsBySubject(subjectId: string, includeTrashed = false): Promise<Subtopic[]> {
    return [...this.subtopics.values()].filter(
      (st) => st.subjectId === subjectId && (includeTrashed || st.lifecycle.isActive()),
    );
  }
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemoryQuestionRepository.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import { IQuestionRepository, QuestionFilter } from '../../../domain/question/IQuestionRepository';
import { Question } from '../../../domain/question/Question';

export class InMemoryQuestionRepository implements IQuestionRepository, SnapshotableRepository {
  private questions = new Map<string, Question>();

  createSnapshot(): unknown {
    return new Map(this.questions);
  }

  restoreSnapshot(snapshot: unknown): void {
    this.questions = new Map(snapshot as Map<string, Question>);
  }

  async save(question: Question): Promise<void> {
    this.questions.set(question.id, question);
  }

  async findById(id: string): Promise<Question | null> {
    return this.questions.get(id) ?? null;
  }

  async listByFilter(filter?: QuestionFilter): Promise<Question[]> {
    let items = [...this.questions.values()].filter((q) => q.lifecycle.isActive());
    if (!filter) return items;

    if (filter.onlyEligibleForSimulation) {
      items = items.filter((q) => q.isEligibleForSimulation());
    }
    if (filter.difficulties && filter.difficulties.length > 0) {
      items = items.filter((q) => filter.difficulties!.includes(q.difficulty));
    }
    if (filter.questionTypes && filter.questionTypes.length > 0) {
      items = items.filter((q) => filter.questionTypes!.includes(q.content.questionType));
    }
    if (filter.nodeRefs && filter.nodeRefs.length > 0) {
      const targetKeys = new Set(filter.nodeRefs.map((r) => r.toKey()));
      items = items.filter((q) =>
        q.classifications.some((c) => targetKeys.has(c.toKey())),
      );
    }
    return items;
  }
}
```

Criar `app/src/application/knowledge/KnowledgeUseCases.ts`:

```typescript
import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import {
  Discipline,
  KnowledgeHierarchyPolicy,
  Subject,
} from '../../domain/knowledge/KnowledgeNodes';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';

export class KnowledgeApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly repo: IKnowledgeRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async createDiscipline(input: {
    id: string;
    name: string;
    description: string;
  }): Promise<Discipline> {
    return this.uow.execute(async (txId) => {
      const existing = await this.repo.listDisciplines(false);
      KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, existing);
      const rev = this.clock.now().toString();
      const meta = SyncMetadata.createInitial(rev, `disc:${input.name}`, new Date().toISOString());
      const discipline = Discipline.create(input.id, input.name, input.description, meta);
      await this.repo.saveDiscipline(discipline, txId);
      this.uow.collectEventsFrom(discipline);
      return discipline;
    });
  }

  public async createSubject(input: {
    id: string;
    disciplineId: string;
    name: string;
    description: string;
    prerequisiteIds: string[];
  }): Promise<Subject> {
    return this.uow.execute(async (txId) => {
      const siblings = await this.repo.listSubjectsByDiscipline(input.disciplineId, false);
      KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, siblings);
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(
        input.id,
        input.prerequisiteIds,
        siblings,
      );
      const rev = this.clock.now().toString();
      const meta = SyncMetadata.createInitial(rev, `subj:${input.name}`, new Date().toISOString());
      const subject = Subject.create(
        input.id,
        input.disciplineId,
        input.name,
        input.description,
        input.prerequisiteIds,
        meta,
      );
      await this.repo.saveSubject(subject, txId);
      this.uow.collectEventsFrom(subject);
      return subject;
    });
  }

  public async updateSubjectPrerequisites(
    subjectId: string,
    prerequisiteIds: string[],
  ): Promise<Subject> {
    return this.uow.execute(async (txId) => {
      const subject = await this.repo.findSubjectById(subjectId);
      if (!subject) throw new Error(`Subject ${subjectId} not found`);
      const siblings = await this.repo.listSubjectsByDiscipline(subject.disciplineId, false);
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(subjectId, prerequisiteIds, siblings);
      const nextSync = subject.syncMetadata.advance(
        this.clock.now().toString(),
        `subj-prereq:${prerequisiteIds.join(',')}`,
        new Date().toISOString(),
      );
      subject.setPrerequisites(prerequisiteIds, nextSync);
      await this.repo.saveSubject(subject, txId);
      return subject;
    });
  }
}
```

Criar `app/src/application/question/QuestionUseCases.ts`:

```typescript
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import { QuestionContent } from '../../domain/question/QuestionContent';
import { DifficultyLevel } from '../../domain/shared/DifficultyLevel';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';

export class QuestionApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly repo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async createPublishedQuestion(input: {
    id: string;
    difficulty: DifficultyLevel;
    content: QuestionContent;
    classifications: ReadonlyArray<KnowledgeNodeRef>;
  }): Promise<Question> {
    return this.uow.execute(async (txId) => {
      const rev = this.clock.now().toString();
      const meta = SyncMetadata.createInitial(
        rev,
        input.content.computeExactFingerprint(),
        new Date().toISOString(),
      );
      const question = Question.createPublished({
        id: input.id,
        difficulty: input.difficulty,
        originKind: 'manual',
        content: input.content,
        classifications: input.classifications,
        syncMetadata: meta,
      });
      await this.repo.save(question, txId);
      this.uow.collectEventsFrom(question);
      return question;
    });
  }

  public async editQuestionContent(
    questionId: string,
    newContent: QuestionContent,
  ): Promise<Question> {
    return this.uow.execute(async (txId) => {
      const question = await this.repo.findById(questionId);
      if (!question) throw new Error(`Question ${questionId} not found`);
      const nextSync = question.syncMetadata.advance(
        this.clock.now().toString(),
        newContent.computeExactFingerprint(),
        new Date().toISOString(),
      );
      question.updateContent(newContent, nextSync);
      await this.repo.save(question, txId);
      this.uow.collectEventsFrom(question);
      return question;
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/question/__tests__/bc01-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/persistence/in-memory/ app/src/application/knowledge/ app/src/application/question/
git commit -m "feat(bc01): implement InMemory repositories and Knowledge/Question use cases (UC-01..UC-10)"
```

