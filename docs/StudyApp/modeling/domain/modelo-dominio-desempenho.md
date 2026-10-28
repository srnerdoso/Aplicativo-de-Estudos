# Modelo de Domínio Tático: Desempenho, Estatísticas e Pontos Fracos (BC-03)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Desempenho e Pontos Fracos (`BC-03`)**, implementando os casos de uso de [[desempenho-pontos-fracos]] e as decisões de [[decisoes-desempenho-pontos-fracos]].

Conforme [[SRS#RN-21 — Dados derivados|RN-21]], estatísticas e pontos fracos são **dados derivados reconstruíveis** a partir das tentativas ativas (`BC-02`) e da árvore de conhecimento (`BC-01`). Apenas a configuração de pesos e dados mínimos (`WeakPointDetectionConfig`) é uma configuração funcional sincronizável ([[SRS#RF-118 — Configurações sincronizáveis|RF-118]]).

## 2. Diagrama de Classes e Projeções do Domínio

```mermaid
classDiagram
    class WeakPointDetectionConfig {
        <<Value Object / Config>>
        +Int minimumResponses
        +Float accuracyWeight
        +Float errorCountWeight
        +Float recencyWeight
        +Float difficultyWeight
        +Float timeWeight
    }

    class WeakPointRecord {
        <<Projected Entity>>
        +WeakPointId id
        +KnowledgeNodeRef nodeRef
        +WeakPointStatus status
        +WeakPointIntensity intensity
        +Float currentScore
        +FactorBreakdown factors
        +RecoveryProgress recovery
        +DateTime detectedAt
        +DateTime recoveredAt
    }

    class RecoveryProgress {
        <<Value Object>>
        +Int consecutiveCorrectCount
        +Float weightedRecoveryScore
        +DateTime lastAttemptedAt
    }

    class FactorBreakdown {
        <<Value Object>>
        +Float errorRateFactor
        +Float errorVolumeFactor
        +Float recencyFactor
        +Float difficultyFactor
        +Float timePressureFactor
        +Int sampleSize
    }

    class PerformanceSummary {
        <<Read Model / Value Object>>
        +DateRange period
        +DimensionScore overall
        +Map~DisciplineId,DimensionScore~ byDiscipline
        +Map~SubjectId,DimensionScore~ bySubject
        +Map~SubtopicId,DimensionScore~ bySubtopic
        +Map~DifficultyLevel,DimensionScore~ byDifficulty
        +Map~QuestionType,DimensionScore~ byQuestionType
    }

    WeakPointRecord *-- RecoveryProgress
    WeakPointRecord *-- FactorBreakdown
```

## 3. Ciclo de Vida do Ponto Fraco (`WeakPointStatus`)

```mermaid
stateDiagram-v2
    [*] --> Active : sampleSize >= minimumResponses AND score >= 0.40
    Active --> Active : nova resposta (atualiza intensidade e RecoveryProgress)
    Active --> Recovered : consecutiveCorrectCount >= 3 AND weightedRecoveryScore >= 3.0
    Recovered --> [*] : preservado no histórico de recuperação (RN-20)
```

## 4. Invariantes do Domínio de Desempenho (`P-01` a `P-10`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `P-01` | Tentativas ou questões em estado `Trashed` nunca entram no cálculo de `PerformanceSummary`, `EvolutionSeries` ou `WeakPointRecord`. | `PerformanceProjectionService` | [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[decisoes-desempenho-pontos-fracos#DD-06 — Reconstrução de dados derivados e exclusão de histórico (RN-21 e RF-51)\|DD-06]] |
| `P-02` | Em `WeakPointDetectionConfig`, `minimumResponses >= 1`, todos os 5 pesos são `>= 0` e a soma dos pesos é `> 0`. | VO `WeakPointDetectionConfig` | [[SRS#RF-39 — Pesos configuráveis\|RF-39]], [[SRS#RF-40 — Dados mínimos\|RF-40]] |
| `P-03` | Um nó temático só pode gerar um `WeakPointRecord` se `sampleSize >= minimumResponses`. | `WeakPointScoringPolicy` | [[SRS#RF-40 — Dados mínimos\|RF-40]], [[decisoes-desempenho-pontos-fracos#DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis\|DD-03]] |
| `P-04` | O índice $S_k$ e cada um dos 5 fatores em `FactorBreakdown` pertencem sempre ao intervalo $[0, 1]$. | `WeakPointScoringPolicy` | [[SRS#RF-38 — Fatores de ponto fraco\|RF-38]], [[decisoes-desempenho-pontos-fracos#DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis\|DD-03]] |
| `P-05` | `WeakPointIntensity` é derivada deterministicamente de $S_k$: `Low` ($[0{,}40, 0{,}60)$), `Moderate` ($[0{,}60, 0{,}75)$), `High` ($[0{,}75, 0{,}90)$), `Critical` ($[0{,}90, 1{,}00]$). | `WeakPointScoringPolicy` | [[SRS#RF-41 — Intensidade\|RF-41]], [[decisoes-desempenho-pontos-fracos#DD-04 — Níveis de intensidade do ponto fraco\|DD-04]] |
| `P-06` | Qualquer resposta incorreta em questão associada a um `WeakPointRecord` `Active` zera `consecutiveCorrectCount` e `weightedRecoveryScore`. | `RecoveryProgressionPolicy` | [[SRS#RN-18 — Recuperação\|RN-18]], [[decisoes-desempenho-pontos-fracos#DD-05 — Regra de recuperação ponderada pela dificuldade (RN-18 e RN-19)\|DD-05]] |
| `P-07` | Um `WeakPointRecord` só transiciona de `Active` para `Recovered` quando `consecutiveCorrectCount >= 3` **e** `weightedRecoveryScore >= 3.0` (com incrementos `Easy = 0.75`, `Medium = 1.0`, `Hard = 1.5`). | `RecoveryProgressionPolicy` | [[SRS#RF-45 — Recuperação de ponto fraco\|RF-45]], [[SRS#RF-46 — Peso da dificuldade na recuperação\|RF-46]], [[SRS#RN-18 — Recuperação\|RN-18]], [[SRS#RN-19 — Dificuldade\|RN-19]] |
| `P-08` | Um `WeakPointRecord` em estado `Recovered` jamais é sobrescrito; se o mesmo nó voltar a ficar fraco posteriormente, um novo registro `Active` é criado mantendo o anterior no histórico. | `PerformanceProjectionService` | [[SRS#RF-47 — Histórico de recuperação\|RF-47]], [[SRS#RN-20 — Histórico de pontos fracos\|RN-20]] |
| `P-09` | A associação de uma resposta a um `Subtopic` propaga a observação estatística para o seu `Subject` pai e para a sua `Discipline` raiz sem duplicar a contagem caso a questão tenha múltiplos subassuntos do mesmo pai. | `PerformanceProjectionService` | [[SRS#RF-36 — Dimensões estatísticas\|RF-36]], [[decisoes-organizacao-conhecimento#D-04 — Classificação temática múltipla\|D-04]] |
| `P-10` | Toda a base de `PerformanceSummary` e `WeakPointRecord` pode ser apagada e integralmente reconstruída a partir dos agregados de `BC-01`, `BC-02` e `WeakPointDetectionConfig`. | `PerformanceProjectionService` | [[SRS#RN-21 — Dados derivados\|RN-21]] |

## 5. Contratos dos Serviços de Domínio

```typescript
interface WeakPointScoringPolicy {
  computeFactors(observations: NodeObservation[], now: Timestamp): FactorBreakdown;
  computeScore(factors: FactorBreakdown, config: WeakPointDetectionConfig): number;
  classifyIntensity(score: number): WeakPointIntensity | null;
}

interface RecoveryProgressionPolicy {
  applyObservation(
    current: RecoveryProgress,
    isCorrect: boolean,
    difficulty: DifficultyLevel | null,
    observedAt: Timestamp
  ): { progress: RecoveryProgress; isRecoveredNow: boolean };
}

interface PerformanceProjectionService {
  querySummary(filter: PerformanceQueryFilter): PerformanceSummary;
  queryEvolution(filter: EvolutionQueryFilter): EvolutionSeries;
  rebuildProjections(): void;
}
```
