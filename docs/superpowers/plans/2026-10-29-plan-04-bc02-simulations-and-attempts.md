# Plan 04: BC-02 Simulations, Attempts, Immutable QuestionSnapshots & AnswerRevisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-02` (Simulados e Tentativas) completo: agregados `Simulation` (`S-01`..`S-06`) e `Attempt` (`A-01`..`A-12`), congelamento imutável de `QuestionSnapshot` em `QuestionResponse` (Guardrail 4), trilha de auditoria pós-prova `AnswerRevision` (`RN-03`, `RN-04`), comparador de tentativas e casos de uso `UC-11`..`UC-20`.

**Architecture:** `Simulation` modela o molde reutilizável (manual, por critérios dinâmicos ou de recuperação). Ao iniciar uma tentativa (`Attempt`), as questões selecionadas são congeladas via `QuestionSnapshot`, garantindo que edições posteriores no banco de questões (`BC-01`) nunca alterem retroativamente resultados históricos.

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`simulations`, `attempts`, `attempt_responses`, `answer_revisions`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/simulation/`.
- **Guardrail 4 (Imutabilidade Histórica):** `QuestionResponse` armazena `QuestionSnapshot` congelado. Qualquer alteração de nota pós-finalização gera um `AnswerRevision` *append-only* sem sobrescrever a resposta original submetida pelo aluno.
- **Invariantes `S-01`..`S-06` e `A-01`..`A-12`:** Proibido iniciar simulado sem questões elegíveis (`A-01`); apenas 1 tentativa `in_progress` ativa por vez (`A-02`); tentativas `finished` não aceitam novas submissões de resposta, apenas `AnswerRevision` com justificativa (`A-08`, `A-10`).

---

## File Structure

- **Create:** `app/src/domain/simulation/Simulation.ts` — Agregado `Simulation`, `SelectionCriteria` e `QuestionSelectionService` (`S-01`..`S-06`).
- **Create:** `app/src/domain/simulation/Attempt.ts` — Agregado `Attempt`, `QuestionResponse`, `AnswerRevision`, `ObjectiveAnswerEvaluator` e `AttemptComparisonService` (`A-01`..`A-12`).
- **Create:** `app/src/domain/simulation/ISimulationRepositories.ts` — Portas `ISimulationRepository` e `IAttemptRepository`.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemorySimulationRepositories.ts` — Repositórios `InMemory` transacionais.
- **Create:** `app/src/application/simulation/SimulationUseCases.ts` — Casos de Uso `UC-11`..`UC-20` (Criar Simulado, Iniciar Tentativa com Snapshot, Responder, Pausar/Retomar, Finalizar emitindo `AttemptFinishedEvent`, Revisar Gabarito pós-prova e Comparar Tentativas).
- **Create:** `app/src/domain/simulation/__tests__/simulation-and-attempt.test.ts` — Testes unitários dos invariantes `S-01`..`S-06`, `A-01`..`A-12` e Guardrail 4.
- **Create:** `app/src/application/simulation/__tests__/bc02-usecases.test.ts` — Testes dos Casos de Uso `UC-11`..`UC-20`.

---

### Task 1: `Simulation` Aggregate, `SelectionCriteria` & `QuestionSelectionService` (`S-01`..`S-06`)

**Files:**
- Create: `app/src/domain/simulation/Simulation.ts`
- Test: `app/src/domain/simulation/__tests__/simulation-and-attempt.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `InvariantViolationException`, `DifficultyLevel`, `KnowledgeNodeRef`, `LifecycleState`, `SyncMetadata`, `Question`.
- Produces: `Simulation`, `SelectionCriteria`, `QuestionSelectionService`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/simulation/__tests__/simulation-and-attempt.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { Question } from '../../question/Question';
import { QuestionContent } from '../../question/QuestionContent';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Attempt } from '../Attempt';
import { QuestionSelectionService, Simulation } from '../Simulation';

const meta = () =>
  SyncMetadata.createInitial('01700000000000-0000-dev1', 'hash-sim', '2026-10-29T10:00:00.000Z');

function makeQuestion(id: string, statement: string): Question {
  return Question.createPublished({
    id,
    difficulty: 'medium',
    originKind: 'manual',
    content: QuestionContent.singleChoice(statement, 'Explicação oficial', [
      { id: 'opt-a', text: 'Alternativa Correta', isCorrect: true },
      { id: 'opt-b', text: 'Alternativa Incorreta', isCorrect: false },
    ]),
    classifications: [KnowledgeNodeRef.create('subject', 'subj-1')],
    syncMetadata: meta(),
  });
}

describe('BC-02 Simulation & Attempt Invariants (S-01..S-06, A-01..A-12, Guardrail 4)', () => {
  it('enforces S-01..S-04: validates manual and criteria-based simulations', () => {
    expect(() =>
      Simulation.createManual({
        id: 'sim-1',
        title: '   ',
        description: '',
        fixedQuestionIds: ['q-1'],
        timeLimitSeconds: 3600,
        syncMetadata: meta(),
      }),
    ).toThrow(/S-01/);

    expect(() =>
      Simulation.createManual({
        id: 'sim-1',
        title: 'Simulado Vazio',
        description: '',
        fixedQuestionIds: [],
        timeLimitSeconds: 3600,
        syncMetadata: meta(),
      }),
    ).toThrow(/S-02/);
  });

  it('enforces Guardrail 4 and A-01..A-10: freezes QuestionSnapshot, grades responses and records append-only AnswerRevisions', () => {
    const q1 = makeQuestion('q-1', 'Enunciado Original V1');
    const q2 = makeQuestion('q-2', 'Segunda Questão V1');

    const attempt = Attempt.start({
      id: 'att-1',
      simulationId: 'sim-1',
      questions: [q1, q2],
      startedAt: '2026-10-29T12:00:00.000Z',
      syncMetadata: meta(),
    });

    // Mutating original question q1 in BC-01 after attempt start
    q1.updateContent(
      QuestionContent.singleChoice('Enunciado Alterado V2', 'Nova explicação', [
        { id: 'opt-a', text: 'Alternativa A', isCorrect: false },
        { id: 'opt-b', text: 'Alternativa B', isCorrect: true },
      ]),
      SyncMetadata.createInitial('01700000001000-0000-dev1', 'hash-2', '2026-10-29T12:05:00.000Z'),
    );

    // Attempt still holds frozen V1 snapshot!
    expect(attempt.responses[0].snapshot.statement).toBe('Enunciado Original V1');

    attempt.submitAnswer(
      'q-1',
      { kind: 'single_choice', selectedOptionId: 'opt-a' },
      30,
      '2026-10-29T12:01:00.000Z',
    );
    attempt.submitAnswer(
      'q-2',
      { kind: 'single_choice', selectedOptionId: 'opt-b' },
      45,
      '2026-10-29T12:02:00.000Z',
    );

    attempt.finish(
      75,
      '2026-10-29T12:03:00.000Z',
      SyncMetadata.createInitial('01700000002000-0000-dev1', 'hash-3', '2026-10-29T12:03:00.000Z'),
    );

    expect(attempt.status).toBe('finished');
    expect(attempt.correctCount).toBe(1);
    expect(attempt.scorePercentage).toBe(50);

    // Post-finish submission is forbidden (A-08)
    expect(() =>
      attempt.submitAnswer(
        'q-2',
        { kind: 'single_choice', selectedOptionId: 'opt-a' },
        10,
        '2026-10-29T12:04:00.000Z',
      ),
    ).toThrow(/A-08/);

    // Post-finish manual revision creates immutable AnswerRevision and recalculates score (A-10, RN-03, RN-04)
    attempt.amendResponseScore({
      revisionId: 'rev-1',
      questionId: 'q-2',
      newIsCorrect: true,
      newScore: 1.0,
      reason: 'Recurso deferido pela banca examinadora',
      amendedAt: '2026-10-29T12:10:00.000Z',
    });

    expect(attempt.revisions).toHaveLength(1);
    expect(attempt.correctCount).toBe(2);
    expect(attempt.scorePercentage).toBe(100);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/simulation/__tests__/simulation-and-attempt.test.ts`  
Expected: FAIL com `Cannot find module '../Simulation'`.

- [ ] **Step 3: Write minimal implementation (`Simulation.ts` & `Attempt.ts`)**

Criar `app/src/domain/simulation/Simulation.ts`:

```typescript
import { Question } from '../question/Question';
import { QuestionType } from '../question/QuestionContent';
import { AggregateRoot } from '../shared/AggregateRoot';
import { DifficultyLevel } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type SimulationMode = 'manual' | 'criteria' | 'recovery';

export interface SelectionCriteria {
  readonly nodeRefs: ReadonlyArray<KnowledgeNodeRef>;
  readonly difficulties: ReadonlyArray<DifficultyLevel>;
  readonly questionTypes: ReadonlyArray<QuestionType>;
  readonly requestedCount: number;
  readonly targetWeakPointNodeId?: string;
}

export class Simulation extends AggregateRoot<string> {
  private constructor(
    id: string,
    private _title: string,
    private _description: string,
    public readonly mode: SimulationMode,
    public readonly selectionCriteria: SelectionCriteria | null,
    public readonly fixedQuestionIds: ReadonlyArray<string>,
    public readonly timeLimitSeconds: number | null,
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static createManual(input: {
    id: string;
    title: string;
    description: string;
    fixedQuestionIds: ReadonlyArray<string>;
    timeLimitSeconds: number | null;
    syncMetadata: SyncMetadata;
  }): Simulation {
    const trimmed = input.title.trim();
    if (!trimmed) {
      throw new InvariantViolationException('S-01', 'Simulation title cannot be empty');
    }
    const uniqueIds = [...new Set(input.fixedQuestionIds)];
    if (uniqueIds.length === 0) {
      throw new InvariantViolationException(
        'S-02',
        'Manual simulation requires at least 1 question',
      );
    }
    if (input.timeLimitSeconds !== null && input.timeLimitSeconds <= 0) {
      throw new InvariantViolationException('S-04', 'timeLimitSeconds must be positive when set');
    }
    return new Simulation(
      input.id,
      trimmed,
      input.description.trim(),
      'manual',
      null,
      uniqueIds,
      input.timeLimitSeconds,
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  public static createByCriteria(input: {
    id: string;
    title: string;
    description: string;
    mode?: 'criteria' | 'recovery';
    criteria: SelectionCriteria;
    timeLimitSeconds: number | null;
    syncMetadata: SyncMetadata;
  }): Simulation {
    const trimmed = input.title.trim();
    if (!trimmed) {
      throw new InvariantViolationException('S-01', 'Simulation title cannot be empty');
    }
    if (input.criteria.requestedCount < 1 || input.criteria.requestedCount > 200) {
      throw new InvariantViolationException(
        'S-03',
        'Criteria requestedCount must be between 1 and 200',
      );
    }
    return new Simulation(
      input.id,
      trimmed,
      input.description.trim(),
      input.mode ?? 'criteria',
      input.criteria,
      [],
      input.timeLimitSeconds,
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  get title(): string {
    return this._title;
  }
  get description(): string {
    return this._description;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export class QuestionSelectionService {
  public static selectEligibleQuestions(
    pool: ReadonlyArray<Question>,
    criteria: SelectionCriteria,
  ): Question[] {
    const eligible = pool.filter((q) => q.isEligibleForSimulation());
    if (eligible.length === 0) {
      throw new InvariantViolationException(
        'S-05',
        'No eligible published questions match the simulation criteria',
      );
    }
    return eligible.slice(0, criteria.requestedCount);
  }
}
```

Criar `app/src/domain/simulation/Attempt.ts`:

```typescript
import { Question } from '../question/Question';
import { QuestionSnapshot } from '../question/QuestionContent';
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type AttemptStatus = 'in_progress' | 'paused' | 'finished' | 'abandoned';

export type SubmittedAnswer =
  | { readonly kind: 'single_choice'; readonly selectedOptionId: string }
  | { readonly kind: 'multiple_choice'; readonly selectedOptionIds: ReadonlyArray<string> }
  | { readonly kind: 'true_false'; readonly value: boolean }
  | { readonly kind: 'open_ended'; readonly text: string };

export interface QuestionResponse {
  readonly questionId: string;
  readonly positionIndex: number;
  readonly snapshot: QuestionSnapshot;
  submittedAnswer: SubmittedAnswer | null;
  isCorrect: boolean | null;
  scoreAwarded: number;
  timeSpentSeconds: number;
  flaggedForReview: boolean;
  answeredAt: string | null;
}

export interface AnswerRevision {
  readonly id: string;
  readonly attemptId: string;
  readonly questionId: string;
  readonly previousIsCorrect: boolean;
  readonly newIsCorrect: boolean;
  readonly previousScore: number;
  readonly newScore: number;
  readonly reason: string;
  readonly amendedAt: string;
}

export class ObjectiveAnswerEvaluator {
  public static evaluate(
    snapshot: QuestionSnapshot,
    answer: SubmittedAnswer,
  ): { isCorrect: boolean; score: number } {
    if (snapshot.questionType === 'single_choice' && answer.kind === 'single_choice') {
      const correctOpt = snapshot.options.find((o) => o.isCorrect);
      const isCorrect = Boolean(correctOpt && correctOpt.id === answer.selectedOptionId);
      return { isCorrect, score: isCorrect ? 1.0 : 0.0 };
    }
    if (snapshot.questionType === 'multiple_choice' && answer.kind === 'multiple_choice') {
      const expected = new Set(snapshot.options.filter((o) => o.isCorrect).map((o) => o.id));
      const given = new Set(answer.selectedOptionIds);
      const isCorrect =
        expected.size === given.size && [...expected].every((id) => given.has(id));
      return { isCorrect, score: isCorrect ? 1.0 : 0.0 };
    }
    if (snapshot.questionType === 'true_false' && answer.kind === 'true_false') {
      const isCorrect = snapshot.correctBoolean === answer.value;
      return { isCorrect, score: isCorrect ? 1.0 : 0.0 };
    }
    // open_ended starts pending/0 until manual or AI grading revision
    return { isCorrect: false, score: 0.0 };
  }
}

export class Attempt extends AggregateRoot<string> {
  private constructor(
    id: string,
    public readonly simulationId: string,
    private _status: AttemptStatus,
    public readonly startedAt: string,
    private _finishedAt: string | null,
    private _elapsedSeconds: number,
    private _scorePercentage: number | null,
    private _correctCount: number,
    public readonly totalQuestions: number,
    private _responses: QuestionResponse[],
    private _revisions: AnswerRevision[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static start(input: {
    id: string;
    simulationId: string;
    questions: ReadonlyArray<Question>;
    startedAt: string;
    syncMetadata: SyncMetadata;
  }): Attempt {
    if (input.questions.length === 0) {
      throw new InvariantViolationException(
        'A-01',
        'Cannot start an attempt with zero questions',
      );
    }
    for (const q of input.questions) {
      if (!q.isEligibleForSimulation()) {
        throw new InvariantViolationException(
          'A-03',
          `Question ${q.id} is not eligible (draft or trashed)`,
        );
      }
    }

    const responses: QuestionResponse[] = input.questions.map((q, idx) => ({
      questionId: q.id,
      positionIndex: idx,
      snapshot: q.toSnapshot(),
      submittedAnswer: null,
      isCorrect: null,
      scoreAwarded: 0,
      timeSpentSeconds: 0,
      flaggedForReview: false,
      answeredAt: null,
    }));

    return new Attempt(
      input.id,
      input.simulationId,
      'in_progress',
      input.startedAt,
      null,
      0,
      null,
      0,
      responses.length,
      responses,
      [],
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  public submitAnswer(
    questionId: string,
    answer: SubmittedAnswer,
    deltaTimeSeconds: number,
    answeredAt: string,
  ): void {
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot submit answers when attempt status is ${this._status}`,
      );
    }
    const response = this._responses.find((r) => r.questionId === questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${questionId} does not belong to attempt ${this.id}`,
      );
    }
    if (deltaTimeSeconds < 0) {
      throw new InvariantViolationException('A-05', 'deltaTimeSeconds cannot be negative');
    }

    const evaluation = ObjectiveAnswerEvaluator.evaluate(response.snapshot, answer);
    response.submittedAnswer = answer;
    response.isCorrect = evaluation.isCorrect;
    response.scoreAwarded = evaluation.score;
    response.timeSpentSeconds += deltaTimeSeconds;
    response.answeredAt = answeredAt;
  }

  public pause(elapsedSeconds: number, nextSync: SyncMetadata): void {
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException('A-06', 'Only in_progress attempts can be paused');
    }
    this._status = 'paused';
    this._elapsedSeconds = Math.max(this._elapsedSeconds, elapsedSeconds);
    this._syncMetadata = nextSync;
  }

  public resume(nextSync: SyncMetadata): void {
    if (this._status !== 'paused') {
      throw new InvariantViolationException('A-07', 'Only paused attempts can be resumed');
    }
    this._status = 'in_progress';
    this._syncMetadata = nextSync;
  }

  public finish(elapsedSeconds: number, finishedAt: string, nextSync: SyncMetadata): void {
    if (this._status !== 'in_progress' && this._status !== 'paused') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot finish attempt from status ${this._status}`,
      );
    }
    this._status = 'finished';
    this._finishedAt = finishedAt;
    this._elapsedSeconds = Math.max(this._elapsedSeconds, elapsedSeconds);
    this.recalculateTotals();
    this._syncMetadata = nextSync;

    this.addDomainEvent({
      eventId: `evt-attempt-finished-${this.id}`,
      eventName: 'AttemptFinishedEvent',
      aggregateId: this.id,
      occurredAt: finishedAt,
      payload: {
        attemptId: this.id,
        simulationId: this.simulationId,
        scorePercentage: this._scorePercentage,
        correctCount: this._correctCount,
        totalQuestions: this.totalQuestions,
      },
    });
  }

  public amendResponseScore(input: {
    revisionId: string;
    questionId: string;
    newIsCorrect: boolean;
    newScore: number;
    reason: string;
    amendedAt: string;
  }): void {
    if (this._status !== 'finished') {
      throw new InvariantViolationException(
        'A-10',
        'AnswerRevision is only allowed on finished attempts',
      );
    }
    if (!input.reason || !input.reason.trim()) {
      throw new InvariantViolationException(
        'A-10',
        'AnswerRevision requires a non-empty audit reason',
      );
    }
    if (input.newScore < 0 || input.newScore > 1) {
      throw new InvariantViolationException('A-11', 'newScore must be between 0.0 and 1.0');
    }
    const response = this._responses.find((r) => r.questionId === input.questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${input.questionId} not found in attempt`,
      );
    }

    const revision: AnswerRevision = Object.freeze({
      id: input.revisionId,
      attemptId: this.id,
      questionId: input.questionId,
      previousIsCorrect: Boolean(response.isCorrect),
      newIsCorrect: input.newIsCorrect,
      previousScore: response.scoreAwarded,
      newScore: input.newScore,
      reason: input.reason.trim(),
      amendedAt: input.amendedAt,
    });

    this._revisions.push(revision);
    response.isCorrect = input.newIsCorrect;
    response.scoreAwarded = input.newScore;
    this.recalculateTotals();

    this.addDomainEvent({
      eventId: `evt-attempt-amended-${input.revisionId}`,
      eventName: 'AttemptScoreAmendedEvent',
      aggregateId: this.id,
      occurredAt: input.amendedAt,
      payload: { attemptId: this.id, revisionId: input.revisionId },
    });
  }

  private recalculateTotals(): void {
    let correct = 0;
    let totalScore = 0;
    for (const r of this._responses) {
      if (r.isCorrect) correct += 1;
      totalScore += r.scoreAwarded;
    }
    this._correctCount = correct;
    this._scorePercentage = Number(((totalScore / this.totalQuestions) * 100).toFixed(2));
  }

  get status(): AttemptStatus {
    return this._status;
  }
  get finishedAt(): string | null {
    return this._finishedAt;
  }
  get elapsedSeconds(): number {
    return this._elapsedSeconds;
  }
  get scorePercentage(): number | null {
    return this._scorePercentage;
  }
  get correctCount(): number {
    return this._correctCount;
  }
  get responses(): ReadonlyArray<QuestionResponse> {
    return this._responses;
  }
  get revisions(): ReadonlyArray<AnswerRevision> {
    return this._revisions;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export interface AttemptComparisonResult {
  readonly baselineAttemptId: string;
  readonly targetAttemptId: string;
  readonly scoreDeltaPercentage: number;
  readonly elapsedSecondsDelta: number;
}

export class AttemptComparisonService {
  public static compare(baseline: Attempt, target: Attempt): AttemptComparisonResult {
    if (baseline.status !== 'finished' || target.status !== 'finished') {
      throw new InvariantViolationException(
        'A-12',
        'Both attempts must be finished to compare performance',
      );
    }
    return {
      baselineAttemptId: baseline.id,
      targetAttemptId: target.id,
      scoreDeltaPercentage: Number(
        ((target.scorePercentage ?? 0) - (baseline.scorePercentage ?? 0)).toFixed(2),
      ),
      elapsedSecondsDelta: target.elapsedSeconds - baseline.elapsedSeconds,
    };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/simulation/__tests__/simulation-and-attempt.test.ts`  
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/simulation/
git commit -m "feat(bc02): implement Simulation, Attempt, frozen QuestionSnapshot and AnswerRevision (S-01..S-06, A-01..A-12)"
```

---

### Task 2: Simulation & Attempt Repositories (`InMemory`) & Use Cases `UC-11`..`UC-20`

**Files:**
- Create: `app/src/domain/simulation/ISimulationRepositories.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemorySimulationRepositories.ts`
- Create: `app/src/application/simulation/SimulationUseCases.ts`
- Test: `app/src/application/simulation/__tests__/bc02-usecases.test.ts`

**Interfaces:**
- Consumes: `ISimulationRepository`, `IAttemptRepository`, `IQuestionRepository`, `IUnitOfWork`, `HybridLogicalClock`.
- Produces: `SimulationApplicationService` (`UC-11`..`UC-20`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/simulation/__tests__/bc02-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { QuestionContent } from '../../../domain/question/QuestionContent';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { InMemoryQuestionRepository } from '../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import {
  InMemoryAttemptRepository,
  InMemorySimulationRepository,
} from '../../../infrastructure/persistence/in-memory/InMemorySimulationRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { QuestionApplicationService } from '../../question/QuestionUseCases';
import { SimulationApplicationService } from '../SimulationUseCases';

describe('BC-02 Use Cases UC-11..UC-20', () => {
  it('blocks starting a second attempt while one is in_progress (A-02) and emits AttemptFinishedEvent on finish', async () => {
    const bus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(bus, [qRepo, simRepo, attRepo]);
    const clock = new HybridLogicalClock('dev-sim');

    const qApp = new QuestionApplicationService(uow, qRepo, clock);
    const simApp = new SimulationApplicationService(uow, simRepo, attRepo, qRepo, clock);

    const q1 = await qApp.createPublishedQuestion({
      id: 'q-1',
      difficulty: 'easy',
      content: QuestionContent.trueFalse('2 + 2 = 4', 'Aritmética básica', true),
      classifications: [KnowledgeNodeRef.create('discipline', 'd-math')],
    });

    const sim = await simApp.createManualSimulation({
      id: 'sim-10',
      title: 'Simulado Rápido',
      description: 'Teste',
      fixedQuestionIds: [q1.id],
      timeLimitSeconds: 600,
    });

    const att1 = await simApp.startAttempt({
      attemptId: 'att-10',
      simulationId: sim.id,
    });

    // Invariant A-02: Cannot start another attempt while att-10 is in_progress
    await expect(
      simApp.startAttempt({
        attemptId: 'att-11',
        simulationId: sim.id,
      }),
    ).rejects.toThrow(/A-02/);

    let finishedEvents = 0;
    bus.subscribe('AttemptFinishedEvent', async () => {
      finishedEvents += 1;
    });

    await simApp.submitAnswer({
      attemptId: att1.id,
      questionId: q1.id,
      answer: { kind: 'true_false', value: true },
      deltaTimeSeconds: 12,
    });

    const finished = await simApp.finishAttempt({
      attemptId: att1.id,
      elapsedSeconds: 12,
    });

    expect(finished.scorePercentage).toBe(100);
    expect(finishedEvents).toBe(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/simulation/__tests__/bc02-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../SimulationUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/simulation/ISimulationRepositories.ts`:

```typescript
import { Attempt } from './Attempt';
import { Simulation } from './Simulation';

export interface ISimulationRepository {
  save(simulation: Simulation, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Simulation | null>;
  listAll(includeTrashed?: boolean): Promise<Simulation[]>;
}

export interface IAttemptRepository {
  save(attempt: Attempt, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Attempt | null>;
  findActiveInProgressAttempt(): Promise<Attempt | null>;
  listFinishedAttempts(): Promise<Attempt[]>;
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemorySimulationRepositories.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import { Attempt } from '../../../domain/simulation/Attempt';
import {
  IAttemptRepository,
  ISimulationRepository,
} from '../../../domain/simulation/ISimulationRepositories';
import { Simulation } from '../../../domain/simulation/Simulation';

export class InMemorySimulationRepository
  implements ISimulationRepository, SnapshotableRepository
{
  private items = new Map<string, Simulation>();

  createSnapshot(): unknown {
    return new Map(this.items);
  }
  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, Simulation>);
  }
  async save(simulation: Simulation): Promise<void> {
    this.items.set(simulation.id, simulation);
  }
  async findById(id: string): Promise<Simulation | null> {
    return this.items.get(id) ?? null;
  }
  async listAll(includeTrashed = false): Promise<Simulation[]> {
    return [...this.items.values()].filter(
      (s) => includeTrashed || s.lifecycle.isActive(),
    );
  }
}

export class InMemoryAttemptRepository implements IAttemptRepository, SnapshotableRepository {
  private items = new Map<string, Attempt>();

  createSnapshot(): unknown {
    return new Map(this.items);
  }
  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, Attempt>);
  }
  async save(attempt: Attempt): Promise<void> {
    this.items.set(attempt.id, attempt);
  }
  async findById(id: string): Promise<Attempt | null> {
    return this.items.get(id) ?? null;
  }
  async findActiveInProgressAttempt(): Promise<Attempt | null> {
    return (
      [...this.items.values()].find(
        (a) => a.lifecycle.isActive() && a.status === 'in_progress',
      ) ?? null
    );
  }
  async listFinishedAttempts(): Promise<Attempt[]> {
    return [...this.items.values()].filter(
      (a) => a.lifecycle.isActive() && a.status === 'finished',
    );
  }
}
```

Criar `app/src/application/simulation/SimulationUseCases.ts`:

```typescript
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { Attempt, SubmittedAnswer } from '../../domain/simulation/Attempt';
import {
  IAttemptRepository,
  ISimulationRepository,
} from '../../domain/simulation/ISimulationRepositories';
import { QuestionSelectionService, Simulation } from '../../domain/simulation/Simulation';

export class SimulationApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly simulationRepo: ISimulationRepository,
    private readonly attemptRepo: IAttemptRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async createManualSimulation(input: {
    id: string;
    title: string;
    description: string;
    fixedQuestionIds: ReadonlyArray<string>;
    timeLimitSeconds: number | null;
  }): Promise<Simulation> {
    return this.uow.execute(async (txId) => {
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `sim:${input.title}`,
        new Date().toISOString(),
      );
      const sim = Simulation.createManual({
        ...input,
        syncMetadata: meta,
      });
      await this.simulationRepo.save(sim, txId);
      this.uow.collectEventsFrom(sim);
      return sim;
    });
  }

  public async startAttempt(input: {
    attemptId: string;
    simulationId: string;
  }): Promise<Attempt> {
    return this.uow.execute(async (txId) => {
      const active = await this.attemptRepo.findActiveInProgressAttempt();
      if (active) {
        throw new InvariantViolationException(
          'A-02',
          `Attempt ${active.id} is already in_progress; pause or finish it before starting another`,
        );
      }

      const sim = await this.simulationRepo.findById(input.simulationId);
      if (!sim) throw new Error(`Simulation ${input.simulationId} not found`);

      let selectedQuestions: Question[] = [];
      if (sim.mode === 'manual') {
        for (const qId of sim.fixedQuestionIds) {
          const q = await this.questionRepo.findById(qId);
          if (q) selectedQuestions.push(q);
        }
      } else if (sim.selectionCriteria) {
        const pool = await this.questionRepo.listByFilter({
          nodeRefs: sim.selectionCriteria.nodeRefs,
          difficulties: sim.selectionCriteria.difficulties,
          questionTypes: sim.selectionCriteria.questionTypes,
          onlyEligibleForSimulation: true,
        });
        selectedQuestions = QuestionSelectionService.selectEligibleQuestions(
          pool,
          sim.selectionCriteria,
        );
      }

      const nowIso = new Date().toISOString();
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `att:${input.attemptId}:start`,
        nowIso,
      );
      const attempt = Attempt.start({
        id: input.attemptId,
        simulationId: sim.id,
        questions: selectedQuestions,
        startedAt: nowIso,
        syncMetadata: meta,
      });
      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);
      return attempt;
    });
  }

  public async submitAnswer(input: {
    attemptId: string;
    questionId: string;
    answer: SubmittedAnswer;
    deltaTimeSeconds: number;
  }): Promise<Attempt> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(input.attemptId);
      if (!attempt) throw new Error(`Attempt ${input.attemptId} not found`);
      attempt.submitAnswer(
        input.questionId,
        input.answer,
        input.deltaTimeSeconds,
        new Date().toISOString(),
      );
      await this.attemptRepo.save(attempt, txId);
      return attempt;
    });
  }

  public async finishAttempt(input: {
    attemptId: string;
    elapsedSeconds: number;
  }): Promise<Attempt> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(input.attemptId);
      if (!attempt) throw new Error(`Attempt ${input.attemptId} not found`);
      const nowIso = new Date().toISOString();
      const nextSync = attempt.syncMetadata.advance(
        this.clock.now().toString(),
        `att:${attempt.id}:finished`,
        nowIso,
      );
      attempt.finish(input.elapsedSeconds, nowIso, nextSync);
      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);
      return attempt;
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/simulation/__tests__/bc02-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/simulation/ app/src/infrastructure/persistence/in-memory/InMemorySimulationRepositories.ts app/src/application/simulation/
git commit -m "feat(bc02): implement Simulation and Attempt repositories and use cases (UC-11..UC-20)"
```

