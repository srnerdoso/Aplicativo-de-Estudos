# Modelo de Domínio Tático: Organização do Conhecimento e Questões

## 1. Objetivo e escopo

Este documento refina o [[modelo-conceitual]] e os casos de uso de [[organizacao-conhecimento]] em nível tático, aplicando as decisões de [[decisoes-organizacao-conhecimento]].

Define: agregados, entidades, value objects, invariantes, serviços de domínio, eventos de domínio e o contrato com contextos futuros.

Não define: persistência (o domínio não conhece SQLite — seção 25 do [[SRS]]), interface, integração com IA ou formatos de importação.

Fora do escopo detalhado: Simulado, Tentativa e Estatísticas, exceto o contrato `QuestionSnapshot` (seção 7).

## 2. Linguagem ubíqua

| Termo (domínio) | Nome no código | Significado |
|---|---|---|
| Disciplina | `Discipline` | Nível mais alto da hierarquia de conhecimento. |
| Assunto | `Subject` | Subdivisão de exatamente uma Disciplina. |
| Subassunto | `Subtopic` | Subdivisão de exatamente um Assunto. |
| Nó de conhecimento | `KnowledgeNode` | Termo genérico para Disciplina, Assunto ou Subassunto. |
| Questão | `Question` | Unidade central de avaliação. |
| Rascunho | `Draft` | Questão gerada por IA ainda não aprovada. |
| Aprovada | `Approved` | Questão definitiva. |
| Lixeira | `Trashed` | Estado de item excluído e ainda recuperável. |
| Classificação temática | `ThematicClassification` | Conjunto de nós escolhidos para a questão. |
| Lote de lixeira | `TrashBatchId` | Identifica os itens movidos juntos para a lixeira numa cascata. |

## 3. Mapa de agregados

```mermaid
classDiagram
    class Discipline {
        <<Aggregate Root>>
        +DisciplineId id
        +NodeName name
        +LifecycleState lifecycle
    }
    class Subject {
        <<Aggregate Root>>
        +SubjectId id
        +DisciplineId disciplineId
        +NodeName name
        +LifecycleState lifecycle
    }
    class Subtopic {
        <<Aggregate Root>>
        +SubtopicId id
        +SubjectId subjectId
        +NodeName name
        +LifecycleState lifecycle
    }
    class Question {
        <<Aggregate Root>>
        +QuestionId id
        +QuestionContent content
        +ApprovalStatus approvalStatus
        +OriginInfo origin
        +Difficulty difficulty
        +Bibliography bibliography
        +String explanation
        +Set~Tag~ tags
        +ThematicClassification classification
        +LifecycleState lifecycle
    }
    class ThematicClassification {
        <<Value Object>>
        +Set~KnowledgeNodeRef~ nodes
    }
    class KnowledgeNodeRef {
        <<Value Object>>
        +NodeKind kind
        +String id
    }

    Subject --> Discipline : disciplineId
    Subtopic --> Subject : subjectId
    Question *-- ThematicClassification
    ThematicClassification *-- "0..*" KnowledgeNodeRef
    KnowledgeNodeRef ..> Discipline : referencia por ID
    KnowledgeNodeRef ..> Subject : referencia por ID
    KnowledgeNodeRef ..> Subtopic : referencia por ID
```

Setas entre agregados são **referências por ID**, nunca composição ([[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia|D-02]]).

## 4. Agregados da hierarquia de conhecimento

### 4.1 Discipline

- **Raiz:** `Discipline`.
- **Atributos:** `id: DisciplineId`, `name: NodeName`, `lifecycle: LifecycleState`.
- **Comportamentos:** `create(name)`, `rename(name)`, `moveToTrash(batchId)`, `restore()`.

### 4.2 Subject (Assunto)

- **Raiz:** `Subject`.
- **Atributos:** `id: SubjectId`, `disciplineId: DisciplineId` (imutável), `name: NodeName`, `lifecycle: LifecycleState`.
- **Comportamentos:** `create(disciplineId, name)`, `rename(name)`, `moveToTrash(batchId)`, `restore()`.

### 4.3 Subtopic (Subassunto)

- **Raiz:** `Subtopic`.
- **Atributos:** `id: SubtopicId`, `subjectId: SubjectId` (imutável), `name: NodeName`, `lifecycle: LifecycleState`.
- **Comportamentos:** `create(subjectId, name)`, `rename(name)`, `moveToTrash(batchId)`, `restore()`.

### 4.4 Value objects compartilhados

| Value Object | Definição | Regras |
|---|---|---|
| `NodeName` | Nome de um nó. | Não vazio após remover espaços nas extremidades. |
| `LifecycleState` | `Active` ou `Trashed { trashedAt, batchId: TrashBatchId }`. | Só `Active` → `Trashed` e `Trashed` → `Active`. A exclusão permanente remove o item; não é um estado. |
| `TrashBatchId` | Identificador de uma operação de envio à lixeira. | Gerado uma vez por operação e compartilhado por todos os itens da cascata. |

### 4.5 Invariantes da hierarquia

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| K-01 | `NodeName` não vazio. | VO `NodeName` | [[SRS#RF-01 — Gerenciamento de disciplinas\|RF-01]] a [[SRS#RF-03 — Gerenciamento de subassuntos\|RF-03]] |
| K-02 | Um Assunto só é criado sob uma Disciplina existente e `Active`. | `KnowledgeHierarchyPolicy` | [[SRS#RF-02 — Gerenciamento de assuntos\|RF-02]], [[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]] |
| K-03 | Um Subassunto só é criado sob um Assunto existente e `Active`. | `KnowledgeHierarchyPolicy` | [[SRS#RF-03 — Gerenciamento de subassuntos\|RF-03]], [[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]] |
| K-04 | Nomes são únicos, sem diferenciar maiúsculas/minúsculas, entre irmãos ativos: Disciplinas entre si; Assuntos da mesma Disciplina; Subassuntos do mesmo Assunto. | `KnowledgeHierarchyPolicy` | Derivada de [[SRS#RF-103 — Cópias incrementadas\|RF-103]] (entidades que "não possam coexistir com o mesmo nome") |
| K-05 | Mover um nó para a lixeira move todos os descendentes `Active` com o mesmo `TrashBatchId`. | `KnowledgeHierarchyPolicy` | [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]] |
| K-06 | Restaurar um nó exige pai `Active` e restaura os descendentes do mesmo `TrashBatchId`. | `KnowledgeHierarchyPolicy` | [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]] |
| K-07 | O vínculo com o pai é imutável após a criação. | Agregados `Subject`, `Subtopic` | Mudar um nó de pai não é exigido pelo DRS |

## 5. Agregado Question

### 5.1 Estrutura

| Atributo | Tipo | Obrigatório | Origem |
|---|---|---|---|
| `id` | `QuestionId` | Sim, imutável | [[modelo-conceitual]] §4 |
| `content` | `QuestionContent` | Sim | [[SRS#RF-09 — Tipos de questão\|RF-09]] |
| `approvalStatus` | `ApprovalStatus` | Sim | [[SRS#RN-06 — Questões geradas\|RN-06]], [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] |
| `origin` | `OriginInfo` | Sim, imutável | [[SRS#RF-14 — Origem da questão\|RF-14]] |
| `difficulty` | `Difficulty` | Não | [[SRS#RF-11 — Dificuldade\|RF-11]] |
| `bibliography` | `Bibliography` | Não | [[SRS#RF-13 — Metadados de questão\|RF-13]] |
| `explanation` | texto | Não | [[SRS#RF-13 — Metadados de questão\|RF-13]] |
| `tags` | conjunto de `Tag` | Não (pode ser vazio) | [[SRS#RF-13 — Metadados de questão\|RF-13]] |
| `classification` | `ThematicClassification` | Sim (pode ser vazia) | [[SRS#RF-04 — Associação de questões\|RF-04]], [[SRS#RF-05 — Questões sem classificação\|RF-05]] |
| `lifecycle` | `LifecycleState` | Sim | [[SRS#RF-138 — Lixeira\|RF-138]] |

### 5.2 Value objects

**`QuestionContent`** — união discriminada por `type`:

| `type` | Campos | Regras |
|---|---|---|
| `SingleChoice` | `prompt`, `options: ChoiceOption[]`, `correctOptionId`, `shuffleLocked?` | `prompt` não vazio; no mínimo 2 opções; ids de opção únicos; texto de opção não vazio; `correctOptionId` existe em `options`; `shuffleLocked` opcional (default `false`). |
| `MultipleChoice` | `prompt`, `options: ChoiceOption[]`, `correctOptionIds`, `shuffleLocked?` | Mesmas regras de opções; `correctOptionIds` não vazio, sem repetição, todos existentes em `options`; `shuffleLocked` opcional (default `false`). |
| `TrueFalse` | `prompt`, `answer: boolean` | `prompt` não vazio; `answer` obrigatório. |
| `OpenEnded` | `prompt`, `expectedAnswer` | `prompt` e `expectedAnswer` não vazios (gabarito não nulo — invariante já registrada no [[modelo-conceitual]] §9). |

`ChoiceOption` = `{ id, text, pinned? }`.

**Demais value objects:**

| Value Object | Definição | Regras |
|---|---|---|
| `ApprovalStatus` | `Draft` ou `Approved`. | Só `Draft` → `Approved`. Não existe estado `Rejeitado` (D-03). |
| `OriginInfo` | `{ source: manual \| ai \| import, createdAt }` | Imutável. |
| `Difficulty` | `{ level: DifficultyLevel, source: user \| ai }` | Os valores de `DifficultyLevel` estão em aberto (PA-01). |
| `Bibliography` | `{ reference, page? }` | `reference` não vazio; `page` só existe com `reference`. |
| `Tag` | Texto livre. | Não vazio; sem duplicatas na mesma questão. Não é entidade ([[modelo-conceitual]] §8). |
| `KnowledgeNodeRef` | `{ kind: discipline \| subject \| subtopic, id }` | — |
| `ThematicClassification` | Conjunto de `KnowledgeNodeRef`. | Sem duplicatas. A regra de não redundância (nó + ancestral) é validada pela `ClassificationPolicy`. |

### 5.3 Comportamentos

| Comando | Efeito | Pré-condição |
|---|---|---|
| `createManual(content, …)` | Cria com `origin.source = manual`, `approvalStatus = Approved`. | — |
| `createFromAI(content, …)` | Cria com `origin.source = ai`, `approvalStatus = Draft`. | — |
| `createFromImport(content, …)` | Cria com `origin.source = import`, `approvalStatus = Approved`. | — |
| `editContent(content)` | Substitui `content`; mantém `id`. | `Active` |
| `editMetadata(explanation, tags, bibliography)` | Substitui os metadados. | `Active` |
| `approve()` | `Draft` → `Approved`. | `Active` e `Draft` |
| `reject(batchId)` | Move para a lixeira; continua `Draft`. | `Active` e `Draft` |
| `classify(classification)` | Substitui a classificação (já validada pela `ClassificationPolicy`). | `Active` |
| `changeDifficulty(difficulty)` | Substitui a dificuldade. | `Active` |
| `moveToTrash(batchId)` | `Active` → `Trashed`. | `Active` |
| `restore()` | `Trashed` → `Active`; `approvalStatus` não muda. | `Trashed` |

### 5.4 Ciclo de vida

```mermaid
stateDiagram-v2
    [*] --> Draft_Active : createFromAI
    [*] --> Approved_Active : createManual / createFromImport
    Draft_Active --> Approved_Active : approve
    Draft_Active --> Draft_Trashed : reject / moveToTrash
    Draft_Trashed --> Draft_Active : restore
    Approved_Active --> Approved_Trashed : moveToTrash
    Approved_Trashed --> Approved_Active : restore
    Draft_Trashed --> [*] : exclusão permanente
    Approved_Trashed --> [*] : exclusão permanente
```

### 5.5 Invariantes da questão

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| Q-01 | `content` é coerente com o seu `type` (regras da seção 5.2). | VO `QuestionContent` | [[SRS#RF-09 — Tipos de questão\|RF-09]] |
| Q-02 | Questão de origem `ai` nasce `Draft`; de origem `manual` ou `import` nasce `Approved`. | Fábricas de `Question` | [[SRS#RN-06 — Questões geradas\|RN-06]], [[SRS#RF-73 — Questões geradas como rascunho\|RF-73]] |
| Q-03 | `Approved` nunca volta a `Draft`. | `Question` | [[SRS#RF-74 — Aprovação de questão\|RF-74]] |
| Q-04 | `reject` só é aceito para `Draft` e move a questão para a lixeira. | `Question` | [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] |
| Q-05 | `origin` é imutável. | `Question` | [[SRS#RF-14 — Origem da questão\|RF-14]] |
| Q-06 | Editar preserva o `id` (sem nova versão). | `Question` | R-05, [[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas\|D-05]] |
| Q-07 | A classificação não contém um nó e um ancestral dele. | `ClassificationPolicy` | [[decisoes-organizacao-conhecimento#D-04 — Classificação temática múltipla\|D-04]] |
| Q-08 | Ao associar, todo nó referenciado existe e está `Active`. | `ClassificationPolicy` | [[SRS#RF-04 — Associação de questões\|RF-04]] |
| Q-09 | A classificação efetiva ignora nós `Trashed`. | `ClassificationPolicy.effectiveNodes` | [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]] |
| Q-10 | Questões `Trashed` não aceitam edição, aprovação nem classificação. | `Question` | [[SRS#RF-138 — Lixeira\|RF-138]] |
| Q-11 | Só questões `Approved` e `Active` são elegíveis para simulados. | Contrato com o contexto de Simulado | Derivada de [[SRS#RN-06 — Questões geradas\|RN-06]] ("não entram automaticamente como questões definitivas") |

## 6. Serviços de domínio e portas

Os serviços são puros: recebem dados por uma porta de leitura e devolvem decisões. A camada de aplicação aplica os resultados aos agregados numa única transação.

```typescript
// Porta implementada na infraestrutura (SQLite); o domínio só conhece a interface.
interface KnowledgeNodeReader {
  find(ref: KnowledgeNodeRef): KnowledgeNodeView | null;
  childrenOf(ref: KnowledgeNodeRef): KnowledgeNodeView[];
  siblingsOf(parent: KnowledgeNodeRef | null, kind: NodeKind): KnowledgeNodeView[];
}

type KnowledgeNodeView = {
  ref: KnowledgeNodeRef;
  parent: KnowledgeNodeRef | null; // null para Discipline
  name: NodeName;
  lifecycle: LifecycleState;
};

interface KnowledgeHierarchyPolicy {
  // K-02, K-03, K-04
  assertCanCreate(kind: NodeKind, parent: KnowledgeNodeRef | null, name: NodeName): void;
  // K-04
  assertCanRename(node: KnowledgeNodeRef, name: NodeName): void;
  // K-05: o próprio nó + descendentes Active, para receber o mesmo TrashBatchId
  collectForTrash(node: KnowledgeNodeRef): KnowledgeNodeRef[];
  // K-06: o nó + descendentes Trashed com o mesmo batchId; erro se o pai não estiver Active
  collectForRestore(node: KnowledgeNodeRef): KnowledgeNodeRef[];
}

interface ClassificationPolicy {
  // Q-07, Q-08
  validate(nodes: KnowledgeNodeRef[]): ThematicClassification;
  // D-04: ancestrais derivados, para estatísticas
  ancestorsOf(node: KnowledgeNodeRef): KnowledgeNodeRef[];
  // Q-09
  effectiveNodes(classification: ThematicClassification): KnowledgeNodeRef[];
}
```

## 7. Eventos de domínio e contrato com contextos futuros

### 7.1 Eventos

| Evento | Emitido quando | Consumidores previstos |
|---|---|---|
| `QuestionCreated` | Qualquer fábrica de `Question`. | Sincronização |
| `QuestionApproved` | `approve()`. | Simulado (passa a ser elegível — Q-11) |
| `QuestionRejected` | `reject()`. | Sincronização, lixeira |
| `QuestionContentEdited` | `editContent()`. | Nenhum obrigatório (histórico usa snapshot — D-05) |
| `QuestionClassified` | `classify()`. | Estatísticas (dados derivados — [[SRS#RN-21 — Dados derivados\|RN-21]]) |
| `KnowledgeNodesTrashed` | Cascata K-05 concluída; contém o `TrashBatchId`. | Sincronização, lixeira |
| `KnowledgeNodesRestored` | Restauração K-06 concluída. | Sincronização, lixeira |

### 7.2 `QuestionSnapshot` (contrato com o contexto de Tentativa)

Cópia imutável gravada pela Tentativa quando a questão é apresentada ([[SRS#RF-29 — Registro completo da tentativa|RF-29]], [[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas|D-05]]):

| Campo | Origem na `Question` |
|---|---|
| `questionId` | `id` |
| `type`, `prompt`, `options` | `content` |
| `correctAnswer` | `correctOptionId` / `correctOptionIds` / `answer` / `expectedAnswer` |
| `explanation` | `explanation` |
| `difficulty` | `difficulty` |
| `capturedAt` | Momento da apresentação |

## 8. Rastreabilidade das decisões

| Decisão | Onde se aplica neste modelo |
|---|---|
| [[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]] | §4.2, §4.3, K-02, K-03 |
| [[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia\|D-02]] | §3, §4, §6 |
| [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] | `ApprovalStatus`, Q-04, §5.4 |
| [[decisoes-organizacao-conhecimento#D-04 — Classificação temática múltipla\|D-04]] | `ThematicClassification`, Q-07, `ClassificationPolicy` |
| [[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas\|D-05]] | Q-06, §7.2 |
| [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]] | `LifecycleState`, `TrashBatchId`, K-05, K-06, Q-09 |

## 9. Pendências remanescentes

- ~~**PA-01 — Níveis de dificuldade:**~~ Resolvido em [[decisoes-desempenho-pontos-fracos#DD-01 — Escala de DifficultyLevel e resolução de PA-01|DD-01]] (`Easy`, `Medium`, `Hard`).
- ~~**PA-02 — Classificação no snapshot:**~~ Resolvido em [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]] e [[decisoes-desempenho-pontos-fracos#DD-02 — Classificação temática nas estatísticas e resolução de PA-02|DD-02]].
- ~~**PA-03 — Critério de duplicidade na importação:**~~ Resolvido em [[decisoes-ciclo-vida-importacao-backup#DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)|DL-02]].

## 10. Próximo passo

Com os agregados deste recorte definidos, o próximo artefato é o **mapa de Bounded Contexts** (seção 10 de [[organizacao-conhecimento]]), usando o contrato da seção 7 como primeira fronteira entre Questões e Simulado/Tentativa.
