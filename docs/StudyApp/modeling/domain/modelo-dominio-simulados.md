# Modelo de Domínio Tático: Simulados e Tentativas (BC-02)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Avaliação: Simulados e Tentativas (`BC-02`)**, implementando os casos de uso de [[simulados-tentativas]] e as decisões de [[decisoes-simulados-tentativas]].

## 2. Mapa de Agregados e Entidades

```mermaid
classDiagram
    class Simulation {
        <<Aggregate Root>>
        +SimulationId id
        +String title
        +SimulationMode mode
        +List~QuestionId~ questionIds
        +SelectionCriteria criteria
        +CorrectionTiming correctionTiming
        +DateTime createdAt
        +LifecycleState lifecycle
    }

    class Attempt {
        <<Aggregate Root>>
        +AttemptId id
        +SimulationId simulationId
        +AttemptStatus status
        +Int currentQuestionIndex
        +List~QuestionResponse~ responses
        +AttemptResult result
        +DateTime startedAt
        +DateTime pausedAt
        +DateTime completedAt
        +LifecycleState lifecycle
    }

    class QuestionResponse {
        <<Entity Interna>>
        +QuestionId questionId
        +QuestionSnapshot snapshot
        +UserAnswer currentAnswer
        +AnswerEvaluation evaluation
        +Int elapsedSeconds
        +DateTime answeredAt
        +List~AnswerRevision~ revisions
    }

    class AnswerRevision {
        <<Value Object>>
        +UserAnswer previousAnswer
        +UserAnswer newAnswer
        +Boolean previousIsCorrect
        +Boolean newIsCorrect
        +DateTime amendedAt
    }

    class AttemptResult {
        <<Value Object>>
        +Int totalQuestions
        +Int correctCount
        +Int wrongCount
        +Int unansweredCount
        +Float accuracyPercent
        +Int totalElapsedSeconds
        +Float averageSecondsPerQuestion
        +Map~DisciplineId,DimensionScore~ byDiscipline
        +Map~SubjectId,DimensionScore~ bySubject
        +Map~SubtopicId,DimensionScore~ bySubtopic
        +Map~DifficultyLevel,DimensionScore~ byDifficulty
    }

    Attempt --> Simulation : simulationId
    Attempt *-- "1..*" QuestionResponse
    QuestionResponse *-- "0..*" AnswerRevision
    Attempt *-- "0..1" AttemptResult
```

## 3. Agregado `Simulation`

### 3.1 Estrutura e Value Objects

| Atributo / VO | Tipo / Campos | Regras |
|---|---|---|
| `id` | `SimulationId` | Identificador único e imutável. |
| `title` | texto | Não vazio após `trim`. |
| `mode` | `'manual' \| 'criteria'` | Modo de criação ([[SRS#RF-15 — Criação de simulados\|RF-15]]). |
| `questionIds` | `QuestionId[]` | Lista ordenada, sem duplicatas, mínimo de 1 questão. |
| `criteria` | `SelectionCriteria \| null` | Obrigatório quando `mode == 'criteria'`; `null` quando `manual`. |
| `correctionTiming` | `'after_each_question' \| 'on_finish'` | Momento configurável da correção ([[SRS#RF-24 — Correção configurável\|RF-24]]). |
| `lifecycle` | `LifecycleState` | `Active` ou `Trashed { trashedAt, batchId }`. |

**`SelectionCriteria`** ([[SRS#RF-17 — Seleção automática|RF-17]] a [[SRS#RF-20 — Mistura de assuntos|RF-20]]):
- `desiredCount: number` (inteiro >= 1);
- `allowMixedDisciplines: boolean`;
- `allowMixedSubjects: boolean`;
- `targetNodes: KnowledgeNodeRef[]`;
- `difficulties: DifficultyLevel[]`;
- `onlyUnanswered: boolean`;
- `previouslyWrong: boolean`;
- `weakPointsOnly: boolean`;
- `randomize: boolean`;
- `seed?: string`.

### 3.2 Invariantes do Simulado (`S-01` a `S-06`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `S-01` | `title` não vazio e `questionIds` contém ao menos 1 questão sem IDs repetidos. | `Simulation` | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-16 — Seleção manual\|RF-16]] |
| `S-02` | Só questões `Approved` e `Active` podem compor um novo simulado. | `QuestionSelectionService` / Porta de `BC-01` | [[SRS#RN-06 — Questões geradas\|RN-06]], `Q-11` |
| `S-03` | Se `allowMixedDisciplines == false`, todas as questões selecionadas pertencem à mesma Disciplina. | `QuestionSelectionService` | [[SRS#RF-19 — Mistura de disciplinas\|RF-19]], [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática\|DS-05]] |
| `S-04` | Se `allowMixedSubjects == false`, todas as questões selecionadas pertencem ao mesmo Assunto. | `QuestionSelectionService` | [[SRS#RF-20 — Mistura de assuntos\|RF-20]], [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática\|DS-05]] |
| `S-05` | Se `mode == 'criteria'`, `criteria` é não nulo e `desiredCount >= 1`. | `Simulation` | [[SRS#RF-17 — Seleção automática\|RF-17]] |
| `S-06` | Mover um `Simulation` para a lixeira move em cascata todas as suas `Attempt`s `Active` com o mesmo `TrashBatchId`. | `SimulationTrashPolicy` | [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas\|DS-06]] |

## 4. Agregado `Attempt`

### 4.1 Máquina de Estados da Tentativa

```mermaid
stateDiagram-v2
    [*] --> InProgress : startAttempt
    InProgress --> Paused : pause
    Paused --> InProgress : resume
    InProgress --> Completed : complete
    Completed --> Completed : amendAnswerAfterCompletion / reviewOpenEvaluation
    InProgress --> Trashed : moveToTrash
    Paused --> Trashed : moveToTrash
    Completed --> Trashed : moveToTrash
    Trashed --> [*] : exclusão permanente
```

### 4.2 Estrutura de `QuestionResponse`, `UserAnswer` e `AnswerEvaluation`

Cada `QuestionResponse` vincula o `QuestionSnapshot` (com `effectiveNodes: KnowledgeNodeRef[]` conforme [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]]) à resposta e avaliação:

- **`UserAnswer`** (união discriminada compatível com `snapshot.type`):
  - `SingleChoiceAnswer { selectedOptionId: string }`
  - `MultipleChoiceAnswer { selectedOptionIds: Set<string> }`
  - `TrueFalseAnswer { value: boolean }`
  - `OpenEndedAnswer { text: string }`
- **`AnswerEvaluation`**:
  - `ObjectiveEvaluation { kind: 'objective', isCorrect: boolean, evaluatedAt: Timestamp }`
  - `OpenAnswerEvaluation { kind: 'open', isCorrect: boolean, scoreRatio: number, feedback: string, evaluatedBy: 'ai' | 'user', aiModel: string | null, reviewStatus: 'pending_review' | 'accepted' | 'rejected' | 'edited_by_user', evaluatedAt: Timestamp }`

### 4.3 Comportamentos de `Attempt`

| Comando | Pré-condição | Efeito |
|---|---|---|
| `startAttempt(simulation, snapshots)` | `simulation` está `Active`; `snapshots` não vazio. | Cria `Attempt` em `InProgress`, congela `optionOrder` e `shuffleLocked` no `QuestionSnapshot` ([[decisoes-simulados-tentativas#DS-07 — Embaralhamento Padrão e Imutável de Alternativas\|DS-07]]), inicializa `responses` com `elapsedSeconds = 0`, `currentAnswer = null`, `revisions = []`. |
| `navigateTo(index)` | `InProgress` e `0 <= index < responses.length`. | Atualiza `currentQuestionIndex` ([[SRS#RF-23 — Navegação\|RF-23]]). |
| `recordAnswer(questionId, answer, elapsedDelta)` | `InProgress`; `answer.type == snapshot.type`; `elapsedDelta >= 0`. | Atualiza `currentAnswer`, soma `elapsedDelta` em `elapsedSeconds`, atualiza `answeredAt`. Não cria `AnswerRevision` ([[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[decisoes-simulados-tentativas#DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision\|DS-03]]). |
| `recordTimeSpent(questionId, elapsedDelta)` | `InProgress` e `elapsedDelta >= 0`. | Acumula tempo mesmo quando o usuário lê a questão sem responder ([[SRS#RF-52 — Tempo por questão\|RF-52]]). |
| `pause(pausedAt)` | `InProgress`. | Muda `status` para `Paused`, registra `pausedAt` ([[SRS#RF-21 — Pausar simulado\|RF-21]]). |
| `resume()` | `Paused`. | Muda `status` para `InProgress`, limpa `pausedAt` ([[SRS#RF-22 — Retomar simulado\|RF-22]]). |
| `complete(openEvaluations, completedAt)` | `InProgress`. | Avalia todas as respostas objetivas e aplica `openEvaluations`; calcula `AttemptResult`; muda para `Completed`; emite `AttemptCompleted`. |
| `amendAnswerAfterCompletion(questionId, newAnswer, newEvaluation, amendedAt)` | `Completed` e `Active`. | Anexa `AnswerRevision { previousAnswer, newAnswer, previousIsCorrect, newIsCorrect, amendedAt }`, atualiza `currentAnswer` e `evaluation`, recalcula `AttemptResult` na própria tentativa e emite `AttemptAnswerAmended` ([[SRS#RN-03 — Alteração posterior\|RN-03]], [[SRS#RN-04 — Histórico de alteração\|RN-04]]). |
| `reviewOpenEvaluation(questionId, updatedEvaluation, reviewedAt)` | `Completed` e questão é `OpenEnded`. | Atualiza `OpenAnswerEvaluation` com a decisão do usuário ([[SRS#RF-75 — Revisão de correção\|RF-75]]); se `isCorrect` mudou, registra revisão e recalcula `AttemptResult`. |
| `moveToTrash(batchId)` / `restore()` | `Active` / `Trashed`. | Transiciona `lifecycle` e emite `AttemptTrashed` / `AttemptRestored`. |

### 4.4 Invariantes da Tentativa (`A-01` a `A-12`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `A-01` | Cada execução de um simulado gera um novo `AttemptId` sem sobrescrever tentativas existentes. | Fábrica `Attempt.startAttempt` | [[SRS#RN-01 — Independência das tentativas\|RN-01]], [[SRS#RN-02 — Histórico\|RN-02]] |
| `A-02` | Toda `QuestionResponse` contém um `QuestionSnapshot` completo e imutável. | `Attempt` | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot\|DS-02]] |
| `A-03` | O tipo de `UserAnswer` deve coincidir com `snapshot.type`, e IDs de opções selecionadas devem pertencer a `snapshot.options`. | `QuestionResponse` | [[SRS#RF-09 — Tipos de questão\|RF-09]] |
| `A-04` | `elapsedSeconds` é sempre um inteiro `>= 0` e nunca decresce. | `QuestionResponse` | [[SRS#RF-52 — Tempo por questão\|RF-52]] |
| `A-05` | Uma tentativa `Paused` não aceita respostas nem incremento de tempo até sofrer `resume()`. | `Attempt` | [[SRS#RF-21 — Pausar simulado\|RF-21]], [[SRS#RF-22 — Retomar simulado\|RF-22]] |
| `A-06` | Alterações de resposta antes de `Completed` não geram `AnswerRevision`. | `Attempt.recordAnswer` | [[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[decisoes-simulados-tentativas#DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision\|DS-03]] |
| `A-07` | Toda alteração de resposta após `Completed` gera obrigatoriamente uma entrada em `revisions` com resposta anterior, nova resposta e timestamp. | `Attempt.amendAnswerAfterCompletion` | [[SRS#RF-27 — Histórico de alteração\|RF-27]], [[SRS#RN-04 — Histórico de alteração\|RN-04]] |
| `A-08` | Toda alteração pós-finalização recalcula o `AttemptResult` da tentativa original sem criar outra tentativa. | `Attempt` + `AttemptScoringService` | [[SRS#RF-28 — Recalcular tentativa\|RF-28]], [[SRS#RN-03 — Alteração posterior\|RN-03]] |
| `A-09` | Toda avaliação de resposta aberta realizada por IA (`evaluatedBy == 'ai'`) possui `aiModel` não vazio. | VO `OpenAnswerEvaluation` | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RN-05 — Resposta aberta\|RN-05]] |
| `A-10` | Em tentativa `Completed`, `totalElapsedSeconds == sum(responses.elapsedSeconds)` e `averageSecondsPerQuestion == totalElapsedSeconds / totalQuestions`. | `AttemptScoringService` | [[SRS#RF-32 — Resultado do simulado\|RF-32]] |
| `A-11` | Questões não respondidas ao finalizar contam como erro (`isCorrect = false`, `unansweredCount` registrado). | `AttemptScoringService` | [[SRS#RF-32 — Resultado do simulado\|RF-32]] |
| `A-12` | Tentativas `Trashed` não aceitam mutações de domínio e são ignoradas em comparações e estatísticas. | `Attempt` | [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas\|DS-06]] |

## 5. Serviços de Domínio e Contratos

```typescript
interface QuestionSelectionService {
  selectQuestions(
    criteria: SelectionCriteria,
    eligiblePool: EligibleQuestionSummary[],
    history: StudyHistorySnapshot
  ): QuestionId[];
}

interface ObjectiveAnswerEvaluator {
  evaluate(snapshot: QuestionSnapshot, answer: UserAnswer | null, now: Timestamp): ObjectiveEvaluation;
}

interface AttemptScoringService {
  calculateResult(responses: QuestionResponse[]): AttemptResult;
}

interface AttemptComparisonService {
  // RF-33: compara duas ou mais tentativas Completed do mesmo Simulation
  compare(attempts: Attempt[]): AttemptComparison;
}

type DimensionScore = {
  total: number;
  correct: number;
  wrong: number;
  accuracyPercent: number;
  averageSeconds: number;
};

type AttemptComparison = {
  simulationId: SimulationId;
  attemptIds: AttemptId[];
  accuracyDeltaPercent: number;
  totalTimeDeltaSeconds: number;
  perQuestionTransitions: {
    questionId: QuestionId;
    outcomesByAttempt: { attemptId: AttemptId; isCorrect: boolean; elapsedSeconds: number }[];
  }[];
};
```

## 6. Eventos de Domínio

| Evento | Emitido quando | Dados principais | Consumidores |
|---|---|---|---|
| `SimulationCreated` | Criação manual ou automática de `Simulation`. | `simulationId`, `mode`, `questionCount` | Sincronização (`BC-07`) |
| `AttemptStarted` | `Attempt.startAttempt()`. | `attemptId`, `simulationId`, `startedAt` | Sincronização (`BC-07`) |
| `AttemptPaused` / `AttemptResumed` | `pause()` / `resume()`. | `attemptId`, `timestamp` | Sincronização (`BC-07`) |
| `AttemptCompleted` | `complete()`. | `attemptId`, `simulationId`, `result`, `responses` | Desempenho (`BC-03`), Sincronização (`BC-07`) |
| `AttemptAnswerAmended` | `amendAnswerAfterCompletion()` ou `reviewOpenEvaluation()`. | `attemptId`, `questionId`, `revision`, `updatedResult` | Desempenho (`BC-03`), Sincronização (`BC-07`) |
| `AttemptTrashed` / `AttemptRestored` | Envio à lixeira ou restauração. | `attemptId`, `batchId` | Desempenho (`BC-03` — [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]]), Lixeira (`BC-06`), Sincronização (`BC-07`) |
