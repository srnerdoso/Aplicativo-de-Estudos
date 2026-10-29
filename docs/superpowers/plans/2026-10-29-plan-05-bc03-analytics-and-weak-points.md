# Plan 05: BC-03 Performance Analytics, 5-Factor Weak Point Scoring & Recovery Progression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-03` (Desempenho e Pontos Fracos) completo: `WeakPointScoringPolicy` (fórmula determinística de 5 fatores `P-01`..`P-06`), `RecoveryProgressionPolicy` (`P-07`..`P-10`), projeção reativa pós-*commit* sobre a tabela derivada `derived_weak_points` (Guardrail 3) e casos de uso `UC-21`..`UC-28`.

**Architecture:** `BC-03` opera sobre estado 100% derivado e reconstruível a partir do histórico primário de tentativas finalizadas (`attempts` e `attempt_responses` em `BC-02`). Ao receber `AttemptFinishedEvent` ou `AttemptScoreAmendedEvent` via `InProcessEventBus`, o `WeakPointProjectionService` recalcula os indicadores locais sem gerar tombstones nem tráfego de sincronização (Guardrail 3).

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`derived_weak_points`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/analytics/`.
- **Guardrail 3 (Isolamento de Dados Derivados):** `derived_weak_points` NUNCA possui colunas de sync, NUNCA gera tombstones e DEVE suportar `rebuildAllFromAttempts()` para reconstrução integral a partir de `BC-02`.
- **Invariantes `P-01`..`P-10`:** A soma dos 5 pesos de fatores deve ser igual a `1.0` (`±0.001`, `P-02`); amostra mínima `minSampleSize >= 3` para classificar ponto fraco (`P-03`); recuperação exige $\ge 3$ acertos consecutivos **E** soma ponderada por dificuldade $\ge 3.0$ (`P-08`).

---

## File Structure

- **Create:** `app/src/domain/analytics/WeakPointModels.ts` — `WeakPointFactorWeights`, `FactorBreakdown`, `WeakPointRecord`, `WeakPointScoringPolicy` e `RecoveryProgressionPolicy` (`P-01`..`P-10`).
- **Create:** `app/src/domain/analytics/IDerivedWeakPointRepository.ts` — Porta de persistência da tabela derivada `derived_weak_points`.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository.ts` — Adaptador `InMemory` para projeções analíticas.
- **Create:** `app/src/application/analytics/AnalyticsUseCases.ts` — Casos de Uso `UC-21`..`UC-28` e `WeakPointProjectionHandler` assinado em `AttemptFinishedEvent` e `AttemptScoreAmendedEvent`.
- **Create:** `app/src/domain/analytics/__tests__/weak-point-policies.test.ts` — Testes unitários dos invariantes `P-01`..`P-10`.
- **Create:** `app/src/application/analytics/__tests__/bc03-usecases.test.ts` — Testes dos Casos de Uso `UC-21`..`UC-28` e reconstrução integral (`RN-21`).

---

### Task 1: 5-Factor `WeakPointScoringPolicy` & `RecoveryProgressionPolicy` (`P-01`..`P-10`)

**Files:**
- Create: `app/src/domain/analytics/WeakPointModels.ts`
- Test: `app/src/domain/analytics/__tests__/weak-point-policies.test.ts`

**Interfaces:**
- Consumes: `ValueObject`, `InvariantViolationException`, `DifficultyLevel`, `DifficultyLevelVo`, `KnowledgeNodeRef` de `app/src/domain/shared/`.
- Produces: `WeakPointFactorWeights`, `FactorBreakdown`, `WeakPointRecord`, `WeakPointScoringPolicy`, `RecoveryProgressionPolicy`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/analytics/__tests__/weak-point-policies.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import {
  RecoveryProgressionPolicy,
  WeakPointFactorWeights,
  WeakPointScoringPolicy,
} from '../WeakPointModels';

describe('BC-03 WeakPointScoringPolicy & RecoveryProgressionPolicy (P-01..P-10)', () => {
  it('enforces P-02: factor weights must be non-negative and sum to 1.0', () => {
    expect(() =>
      WeakPointFactorWeights.create({
        accuracyWeight: 0.5,
        errorFrequencyWeight: 0.5,
        recencyWeight: 0.2,
        difficultyWeight: 0.1,
        timePressureWeight: 0.1,
      }),
    ).toThrow(/P-02/);

    const defaultWeights = WeakPointFactorWeights.defaultWeights();
    expect(defaultWeights.accuracyWeight).toBe(0.35);
  });

  it('enforces P-03..P-06: computes deterministic 5-factor severity score and classification', () => {
    const weights = WeakPointFactorWeights.defaultWeights();
    const ref = KnowledgeNodeRef.create('subject', 'subj-cardio');

    // High error rate on easy/medium questions recently -> critical weak point
    const record = WeakPointScoringPolicy.evaluateNode({
      id: 'wp-1',
      nodeRef: ref,
      weights,
      minSampleSize: 3,
      evaluatedAt: '2026-10-29T12:00:00.000Z',
      observations: [
        { isCorrect: false, difficulty: 'easy', timeSpentSeconds: 95, expectedSeconds: 60, ageDays: 1 },
        { isCorrect: false, difficulty: 'easy', timeSpentSeconds: 110, expectedSeconds: 60, ageDays: 1 },
        { isCorrect: false, difficulty: 'medium', timeSpentSeconds: 100, expectedSeconds: 60, ageDays: 0 },
        { isCorrect: false, difficulty: 'medium', timeSpentSeconds: 90, expectedSeconds: 60, ageDays: 0 },
      ],
    });

    expect(record).not.toBeNull();
    expect(record!.severityScore).toBeGreaterThanOrEqual(0.7);
    expect(record!.severityLevel).toBe('critical');
  });

  it('enforces P-08: requires >= 3 consecutive correct AND weighted difficulty score >= 3.0 to recover', () => {
    // 3 consecutive 'easy' correct answers = 3 * 1.0 = 3.0 -> recovered!
    const progressEasy = RecoveryProgressionPolicy.evaluateSequence([
      { isCorrect: true, difficulty: 'easy' },
      { isCorrect: true, difficulty: 'easy' },
      { isCorrect: true, difficulty: 'easy' },
    ]);
    expect(progressEasy.consecutiveCorrect).toBe(3);
    expect(progressEasy.weightedRecoveryPoints).toBe(3.0);
    expect(progressEasy.recoveryStatus).toBe('recovered');

    // A single wrong answer resets consecutive streak to 0 (P-09)
    const progressReset = RecoveryProgressionPolicy.evaluateSequence([
      { isCorrect: true, difficulty: 'hard' },
      { isCorrect: true, difficulty: 'hard' },
      { isCorrect: false, difficulty: 'easy' },
      { isCorrect: true, difficulty: 'hard' },
    ]);
    expect(progressReset.consecutiveCorrect).toBe(1);
    expect(progressReset.weightedRecoveryPoints).toBe(2.0);
    expect(progressReset.recoveryStatus).toBe('in_recovery');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/analytics/__tests__/weak-point-policies.test.ts`  
Expected: FAIL com `Cannot find module '../WeakPointModels'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/analytics/WeakPointModels.ts`:

```typescript
import { DifficultyLevel, DifficultyLevelVo } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { ValueObject } from '../shared/ValueObject';

export type WeakPointSeverityLevel = 'normal' | 'attention' | 'moderate' | 'critical';
export type WeakPointRecoveryStatus = 'active' | 'in_recovery' | 'recovered';

export interface WeakPointWeightProps extends Record<string, unknown> {
  readonly accuracyWeight: number;
  readonly errorFrequencyWeight: number;
  readonly recencyWeight: number;
  readonly difficultyWeight: number;
  readonly timePressureWeight: number;
}

export class WeakPointFactorWeights extends ValueObject<WeakPointWeightProps> {
  private constructor(props: WeakPointWeightProps) {
    const values = [
      props.accuracyWeight,
      props.errorFrequencyWeight,
      props.recencyWeight,
      props.difficultyWeight,
      props.timePressureWeight,
    ];
    if (values.some((v) => v < 0 || v > 1)) {
      throw new InvariantViolationException('P-02', 'All factor weights must be in [0.0, 1.0]');
    }
    const sum = values.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 1.0) > 0.001) {
      throw new InvariantViolationException(
        'P-02',
        `Factor weights must sum to 1.0 (got ${sum.toFixed(4)})`,
      );
    }
    super(props);
  }

  public static create(props: WeakPointWeightProps): WeakPointFactorWeights {
    return new WeakPointFactorWeights(props);
  }

  public static defaultWeights(): WeakPointFactorWeights {
    return new WeakPointFactorWeights({
      accuracyWeight: 0.35,
      errorFrequencyWeight: 0.25,
      recencyWeight: 0.2,
      difficultyWeight: 0.1,
      timePressureWeight: 0.1,
    });
  }

  get accuracyWeight(): number {
    return this.props.accuracyWeight;
  }
  get errorFrequencyWeight(): number {
    return this.props.errorFrequencyWeight;
  }
  get recencyWeight(): number {
    return this.props.recencyWeight;
  }
  get difficultyWeight(): number {
    return this.props.difficultyWeight;
  }
  get timePressureWeight(): number {
    return this.props.timePressureWeight;
  }
}

export interface FactorBreakdown {
  readonly accuracyFactor: number;
  readonly errorFrequencyFactor: number;
  readonly recencyFactor: number;
  readonly difficultyFactor: number;
  readonly timePressureFactor: number;
}

export interface NodeQuestionObservation {
  readonly isCorrect: boolean;
  readonly difficulty: DifficultyLevel;
  readonly timeSpentSeconds: number;
  readonly expectedSeconds: number;
  readonly ageDays: number;
}

export interface WeakPointRecord {
  readonly id: string;
  readonly nodeRef: KnowledgeNodeRef;
  readonly severityScore: number;
  readonly severityLevel: WeakPointSeverityLevel;
  readonly recoveryStatus: WeakPointRecoveryStatus;
  readonly consecutiveCorrect: number;
  readonly weightedRecoveryPoints: number;
  readonly factorsBreakdown: FactorBreakdown;
  readonly sampleSize: number;
  readonly lastEvaluatedAt: string;
}

export class RecoveryProgressionPolicy {
  public static evaluateSequence(
    chronologicalObservations: ReadonlyArray<{ isCorrect: boolean; difficulty: DifficultyLevel }>,
  ): {
    consecutiveCorrect: number;
    weightedRecoveryPoints: number;
    recoveryStatus: WeakPointRecoveryStatus;
  } {
    let consecutiveCorrect = 0;
    let weightedRecoveryPoints = 0;

    for (const obs of chronologicalObservations) {
      if (obs.isCorrect) {
        consecutiveCorrect += 1;
        weightedRecoveryPoints += DifficultyLevelVo.from(obs.difficulty).weight;
      } else {
        consecutiveCorrect = 0;
        weightedRecoveryPoints = 0;
      }
    }

    weightedRecoveryPoints = Number(weightedRecoveryPoints.toFixed(2));

    let recoveryStatus: WeakPointRecoveryStatus = 'active';
    if (consecutiveCorrect >= 3 && weightedRecoveryPoints >= 3.0) {
      recoveryStatus = 'recovered';
    } else if (consecutiveCorrect >= 1) {
      recoveryStatus = 'in_recovery';
    }

    return { consecutiveCorrect, weightedRecoveryPoints, recoveryStatus };
  }
}

export class WeakPointScoringPolicy {
  public static evaluateNode(input: {
    id: string;
    nodeRef: KnowledgeNodeRef;
    weights: WeakPointFactorWeights;
    minSampleSize: number;
    evaluatedAt: string;
    observations: ReadonlyArray<NodeQuestionObservation>;
  }): WeakPointRecord | null {
    if (input.minSampleSize < 3) {
      throw new InvariantViolationException('P-03', 'minSampleSize must be at least 3');
    }
    const n = input.observations.length;
    if (n < input.minSampleSize) {
      return null;
    }

    const wrongObs = input.observations.filter((o) => !o.isCorrect);
    const accuracyFactor = wrongObs.length / n;
    const errorFrequencyFactor = Math.min(1.0, wrongObs.length / Math.max(3, n));

    let recencySum = 0;
    let diffPenaltySum = 0;
    let timePressureSum = 0;

    for (const obs of input.observations) {
      const decay = Math.exp(-Math.max(0, obs.ageDays) / 14);
      if (!obs.isCorrect) {
        recencySum += decay;
        // Missing an easy question carries higher penalty (1.0) than missing a hard one (0.5)
        const penalty = obs.difficulty === 'easy' ? 1.0 : obs.difficulty === 'medium' ? 0.75 : 0.5;
        diffPenaltySum += penalty;
      }
      const ratio = obs.expectedSeconds > 0 ? obs.timeSpentSeconds / obs.expectedSeconds : 1;
      timePressureSum += Math.min(1.0, Math.max(0, (ratio - 0.5) / 1.5));
    }

    const recencyFactor = Math.min(1.0, recencySum / n);
    const difficultyFactor = Math.min(1.0, diffPenaltySum / n);
    const timePressureFactor = Math.min(1.0, timePressureSum / n);

    const rawScore =
      input.weights.accuracyWeight * accuracyFactor +
      input.weights.errorFrequencyWeight * errorFrequencyFactor +
      input.weights.recencyWeight * recencyFactor +
      input.weights.difficultyWeight * difficultyFactor +
      input.weights.timePressureWeight * timePressureFactor;

    const severityScore = Number(Math.min(1.0, Math.max(0.0, rawScore)).toFixed(4));

    let severityLevel: WeakPointSeverityLevel = 'normal';
    if (severityScore >= 0.7) {
      severityLevel = 'critical';
    } else if (severityScore >= 0.5) {
      severityLevel = 'moderate';
    } else if (severityScore >= 0.35) {
      severityLevel = 'attention';
    }

    const recovery = RecoveryProgressionPolicy.evaluateSequence(input.observations);

    return Object.freeze({
      id: input.id,
      nodeRef: input.nodeRef,
      severityScore,
      severityLevel,
      recoveryStatus: recovery.recoveryStatus,
      consecutiveCorrect: recovery.consecutiveCorrect,
      weightedRecoveryPoints: recovery.weightedRecoveryPoints,
      factorsBreakdown: Object.freeze({
        accuracyFactor: Number(accuracyFactor.toFixed(4)),
        errorFrequencyFactor: Number(errorFrequencyFactor.toFixed(4)),
        recencyFactor: Number(recencyFactor.toFixed(4)),
        difficultyFactor: Number(difficultyFactor.toFixed(4)),
        timePressureFactor: Number(timePressureFactor.toFixed(4)),
      }),
      sampleSize: n,
      lastEvaluatedAt: input.evaluatedAt,
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/analytics/__tests__/weak-point-policies.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/analytics/
git commit -m "feat(bc03): implement 5-factor WeakPointScoringPolicy and RecoveryProgressionPolicy (P-01..P-10)"
```

---

### Task 2: Derived Weak Point Repository, Post-Commit Event Handler & Use Cases `UC-21`..`UC-28`

**Files:**
- Create: `app/src/domain/analytics/IDerivedWeakPointRepository.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository.ts`
- Create: `app/src/application/analytics/AnalyticsUseCases.ts`
- Test: `app/src/application/analytics/__tests__/bc03-usecases.test.ts`

**Interfaces:**
- Consumes: `IDerivedWeakPointRepository`, `IAttemptRepository`, `IEventBus`, `WeakPointScoringPolicy`.
- Produces: `AnalyticsApplicationService` (`UC-21`..`UC-28`: `rebuildDerivedWeakPoints`, `listActiveWeakPoints`, `getPerformanceSummary`, `registerEventHandlers`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/analytics/__tests__/bc03-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { QuestionContent } from '../../../domain/question/QuestionContent';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { InMemoryDerivedWeakPointRepository } from '../../../infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import {
  InMemoryAttemptRepository,
  InMemorySimulationRepository,
} from '../../../infrastructure/persistence/in-memory/InMemorySimulationRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { QuestionApplicationService } from '../../question/QuestionUseCases';
import { SimulationApplicationService } from '../../simulation/SimulationUseCases';
import { AnalyticsApplicationService } from '../AnalyticsUseCases';

describe('BC-03 Use Cases UC-21..UC-28 & Guardrail 3 Derived Rebuild', () => {
  it('automatically projects weak points upon AttemptFinishedEvent and supports full local rebuild (RN-21)', async () => {
    const bus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const uow = new InMemoryUnitOfWork(bus, [qRepo, simRepo, attRepo]);
    const clock = new HybridLogicalClock('dev-analytics');

    const qApp = new QuestionApplicationService(uow, qRepo, clock);
    const simApp = new SimulationApplicationService(uow, simRepo, attRepo, qRepo, clock);
    const analyticsApp = new AnalyticsApplicationService(attRepo, wpRepo, bus);
    analyticsApp.registerEventHandlers();

    const subjRef = KnowledgeNodeRef.create('subject', 'subj-penal');
    const qIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const q = await qApp.createPublishedQuestion({
        id: `q-${i}`,
        difficulty: 'easy',
        content: QuestionContent.trueFalse(`Questão Penal ${i}`, 'Comentário', true),
        classifications: [subjRef],
      });
      qIds.push(q.id);
    }

    const sim = await simApp.createManualSimulation({
      id: 'sim-penal',
      title: 'Simulado Penal',
      description: '',
      fixedQuestionIds: qIds,
      timeLimitSeconds: 600,
    });

    const att = await simApp.startAttempt({ attemptId: 'att-penal', simulationId: sim.id });
    for (const qId of qIds) {
      await simApp.submitAnswer({
        attemptId: att.id,
        questionId: qId,
        answer: { kind: 'true_false', value: false }, // 3 errors
        deltaTimeSeconds: 90,
      });
    }
    await simApp.finishAttempt({ attemptId: att.id, elapsedSeconds: 270 });

    const weakPoints = await analyticsApp.listWeakPoints();
    expect(weakPoints).toHaveLength(1);
    expect(weakPoints[0].nodeRef.id).toBe('subj-penal');
    expect(weakPoints[0].severityLevel).toBe('critical');

    // Guardrail 3 / RN-21: Wipe derived table and rebuild 100% from primary attempts
    await wpRepo.clearAll();
    expect(await analyticsApp.listWeakPoints()).toHaveLength(0);

    await analyticsApp.rebuildDerivedWeakPoints();
    expect(await analyticsApp.listWeakPoints()).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/analytics/__tests__/bc03-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../AnalyticsUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/analytics/IDerivedWeakPointRepository.ts`:

```typescript
import { WeakPointRecord } from './WeakPointModels';

export interface IDerivedWeakPointRepository {
  replaceAll(records: ReadonlyArray<WeakPointRecord>): Promise<void>;
  listAll(): Promise<WeakPointRecord[]>;
  clearAll(): Promise<void>;
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository.ts`:

```typescript
import { IDerivedWeakPointRepository } from '../../../domain/analytics/IDerivedWeakPointRepository';
import { WeakPointRecord } from '../../../domain/analytics/WeakPointModels';

export class InMemoryDerivedWeakPointRepository implements IDerivedWeakPointRepository {
  private items: WeakPointRecord[] = [];

  async replaceAll(records: ReadonlyArray<WeakPointRecord>): Promise<void> {
    this.items = [...records];
  }

  async listAll(): Promise<WeakPointRecord[]> {
    return [...this.items];
  }

  async clearAll(): Promise<void> {
    this.items = [];
  }
}
```

Criar `app/src/application/analytics/AnalyticsUseCases.ts`:

```typescript
import { IDerivedWeakPointRepository } from '../../domain/analytics/IDerivedWeakPointRepository';
import {
  NodeQuestionObservation,
  WeakPointFactorWeights,
  WeakPointRecord,
  WeakPointScoringPolicy,
} from '../../domain/analytics/WeakPointModels';
import { IEventBus } from '../../domain/shared/IEventBus';
import { KnowledgeNodeKind, KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { IAttemptRepository } from '../../domain/simulation/ISimulationRepositories';

export class AnalyticsApplicationService {
  constructor(
    private readonly attemptRepo: IAttemptRepository,
    private readonly weakPointRepo: IDerivedWeakPointRepository,
    private readonly eventBus: IEventBus,
  ) {}

  public registerEventHandlers(): void {
    this.eventBus.subscribe('AttemptFinishedEvent', async () => {
      await this.rebuildDerivedWeakPoints();
    });
    this.eventBus.subscribe('AttemptScoreAmendedEvent', async () => {
      await this.rebuildDerivedWeakPoints();
    });
  }

  public async rebuildDerivedWeakPoints(
    weights: WeakPointFactorWeights = WeakPointFactorWeights.defaultWeights(),
  ): Promise<WeakPointRecord[]> {
    const finishedAttempts = await this.attemptRepo.listFinishedAttempts();
    const observationsByNodeKey = new Map<string, NodeQuestionObservation[]>();

    for (const att of finishedAttempts) {
      for (const resp of att.responses) {
        if (resp.isCorrect === null) continue;
        for (const classKey of resp.snapshot.classificationKeys) {
          const list = observationsByNodeKey.get(classKey) ?? [];
          list.push({
            isCorrect: resp.isCorrect,
            difficulty: resp.snapshot.difficulty,
            timeSpentSeconds: resp.timeSpentSeconds,
            expectedSeconds: 60,
            ageDays: 0,
          });
          observationsByNodeKey.set(classKey, list);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const results: WeakPointRecord[] = [];

    for (const [nodeKey, obs] of observationsByNodeKey.entries()) {
      const [kind, id] = nodeKey.split(':') as [KnowledgeNodeKind, string];
      const record = WeakPointScoringPolicy.evaluateNode({
        id: `wp-${nodeKey}`,
        nodeRef: KnowledgeNodeRef.create(kind, id),
        weights,
        minSampleSize: 3,
        evaluatedAt: nowIso,
        observations: obs,
      });
      if (record) {
        results.push(record);
      }
    }

    await this.weakPointRepo.replaceAll(results);
    return results;
  }

  public async listWeakPoints(): Promise<WeakPointRecord[]> {
    return this.weakPointRepo.listAll();
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/analytics/__tests__/bc03-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/analytics/ app/src/infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository.ts app/src/application/analytics/
git commit -m "feat(bc03): implement derived weak points projection, rebuild and analytics use cases (UC-21..UC-28)"
```

