# Decisões da Seção 9 e Modelo de Domínio Tático (Questões) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as 6 decisões de modelagem que fecham as pendências da seção 9 de `organizacao-conhecimento.md`, produzir o Modelo de Domínio Tático (agregados, entidades, value objects, invariantes, serviços e eventos) do recorte de Organização do Conhecimento e Questões e propagar as decisões aos documentos existentes.

**Architecture:** Três artefatos Markdown/Mermaid no vault Obsidian `docs/StudyApp/`: (1) um registro de decisões novo, fonte única das decisões D-01 a D-06; (2) um modelo tático novo, derivado do SRS + modelo conceitual + decisões; (3) ajustes pontuais no modelo conceitual e nos casos de uso para remover contradições com as decisões. O SRS **não** é alterado (é a fonte normativa).

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`classDiagram`, `stateDiagram-v2`), PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]`; headings do SRS usam travessão `—` (U+2014), ex.: `[[SRS#RF-138 — Lixeira|RF-138]]`.
- **Dentro de tabelas Markdown**, o pipe do alias deve ser escapado: `[[SRS#RF-138 — Lixeira\|RF-138]]` (senão o Obsidian quebra a coluna).
- Diagramas em Mermaid (DR-02 do SRS). Formalizar só o que tem impacto no domínio (DR-03).
- Não introduzir requisitos funcionais novos (SRS §27, §29). Toda regra nova deve citar o RF/RN ou a decisão D-XX de origem.
- O domínio não conhece SQLite (SRS §25, item 2).
- Nomes de tipos de código em inglês (`Question`, `QuestionContent`, `ApprovalStatus`), texto em português — padrão já usado no modelo conceitual.
- Arquivos novos com fim de linha LF e codificação UTF-8.
- Decisões aceitas pelo usuário em 2026-10-27:
  - D-01: Assunto → exatamente 1 Disciplina; Subassunto → exatamente 1 Assunto; pai com 0..* filhos.
  - D-02: Disciplina, Assunto e Subassunto são agregados independentes, filho referencia pai por ID.
  - D-03: rejeitar rascunho de IA = mover para a lixeira (RF-138); `ApprovalStatus` = Rascunho | Aprovado; revoga a R-04 anterior.
  - D-04: questão guarda só os nós escolhidos; ancestrais derivados; proibido nó + ancestral; ramos diferentes permitidos.
  - D-05: edição altera a própria questão (R-05); a Tentativa guarda snapshot (RF-29).
  - D-06: excluir nó → nó e descendentes vão para a lixeira em cascata; questões permanecem; restaurar nó restaura a subárvore.

---

### Task 1: Registro de decisões D-01 a D-06

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md`

**Interfaces:**
- Consumes: headings do SRS (`RF-02 — Gerenciamento de assuntos`, `RF-04 — Associação de questões`, `RF-05 — Questões sem classificação`, `RF-29 — Registro completo da tentativa`, `RF-36 — Dimensões estatísticas`, `RF-93 — Dados sincronizados`, `RF-98 — Conflitos`, `RF-105 — Exclusões`, `RF-138 — Lixeira`, `RF-139 — Exclusão permanente`, `RN-06 — Questões geradas`, `RN-15 — Exclusões sincronizadas`, `RN-17 — Lixeira`).
- Produces: headings que as Tasks 2–4 linkam, **exatamente**:
  - `D-01 — Cardinalidade da hierarquia`
  - `D-02 — Fronteira dos agregados da hierarquia`
  - `D-03 — Rejeição de rascunho gerado por IA`
  - `D-04 — Classificação temática múltipla`
  - `D-05 — Edição de questões já utilizadas`
  - `D-06 — Exclusão de nós com descendentes ou questões`
  - Nome de arquivo para wikilink: `decisoes-organizacao-conhecimento`.

- [ ] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: Organização do Conhecimento e Questões

**Status:** Aceitas
**Data:** 2026-10-27
**Origem:** pendências da seção 9 de [[organizacao-conhecimento]] e inconsistências do [[modelo-conceitual]].

Fonte normativa: [[SRS]]. Estas são decisões de projeto derivadas do DRS (seção 27 do SRS: "entidades e agregados", "estrutura da lixeira", "representação de versões"). Elas **não** criam requisitos funcionais novos.

---

### D-01 — Cardinalidade da hierarquia

**Contexto:** a tabela de relacionamentos do modelo conceitual descrevia vínculos `1:1`, enquanto o diagrama mostrava `0..*` filhos por pai.

**Decisão:**
- Cada Assunto pertence a **exatamente uma** Disciplina.
- Cada Subassunto pertence a **exatamente um** Assunto.
- Uma Disciplina possui `0..*` Assuntos; um Assunto possui `0..*` Subassuntos.

**Justificativa:** [[SRS#RF-02 — Gerenciamento de assuntos|RF-02]] exige o vínculo do Assunto com a Disciplina; nenhum requisito limita a quantidade de filhos.

**Consequências:** a tabela de relacionamentos do modelo conceitual passa a usar `N:1`. O vínculo Subassunto → Assunto é obrigatório.

**Alternativa descartada:** Subassunto pertencente a vários Assuntos (`N:M`) — tornaria ambígua a derivação de ancestrais (D-04) e as estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]).

---

### D-02 — Fronteira dos agregados da hierarquia

**Contexto:** o modelo conceitual propunha o agregado `KnowledgeTree` (raiz Disciplina) e o marcava como "candidato a revisão".

**Decisão:** `Discipline`, `Subject` (Assunto) e `Subtopic` (Subassunto) são **agregados independentes**. O filho referencia o pai por ID. O agregado `KnowledgeTree` é descartado.

**Justificativa:**
- A sincronização trata disciplinas e assuntos como itens ([[SRS#RF-93 — Dados sincronizados|RF-93]]); conflitos ([[SRS#RF-98 — Conflitos|RF-98]]) e lixeira ([[SRS#RF-138 — Lixeira|RF-138]]) operam por item. Um agregado único transformaria qualquer edição de um Subassunto num conflito da Disciplina inteira.
- Os casos de uso UC-01 a UC-03 manipulam cada nó individualmente.

**Consequências:** as invariantes que cruzam nós (pai existente e ativo, cascata para a lixeira) passam a ser garantidas pelo serviço de domínio `KnowledgeHierarchyPolicy`. A camada de aplicação executa a operação inteira numa única transação; o domínio não conhece SQLite.

**Alternativa descartada:** `KnowledgeTree` único.

---

### D-03 — Rejeição de rascunho gerado por IA

**Contexto:** o modelo conceitual listava `Rejeitado` como estado de `ApprovalStatus` e, ao mesmo tempo, a R-04 mandava destruir o rascunho rejeitado sem passar pela lixeira.

**Decisão:**
- `ApprovalStatus` tem apenas dois valores: `Draft` (Rascunho) e `Approved` (Aprovado).
- Rejeitar um rascunho **move a questão para a lixeira**, como qualquer exclusão ([[SRS#RF-138 — Lixeira|RF-138]]).
- Um rascunho restaurado da lixeira volta como `Draft`.
- A exclusão permanente segue a política de retenção ([[SRS#RF-139 — Exclusão permanente|RF-139]]) e a propagação de exclusões entre dispositivos ([[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

**Revoga:**
- a R-04 anterior ("rascunhos rejeitados são destruídos permanentemente, sem passar pela lixeira");
- a decisão 3 da seção 8 do [[modelo-conceitual]];
- a invariante 5 da seção 8 de [[organizacao-conhecimento]].

**Justificativa:** alinhamento com [[SRS#RF-138 — Lixeira|RF-138]] e [[SRS#RN-17 — Lixeira|RN-17]]; evita perda acidental de um rascunho rejeitado por engano. [[SRS#RN-06 — Questões geradas|RN-06]] continua atendida: o rascunho nunca vira questão definitiva sem aprovação.

**Alternativas descartadas:** persistir `Rejeitado` como estado; destruição imediata (R-04 original).

---

### D-04 — Classificação temática múltipla

**Contexto:** [[SRS#RF-04 — Associação de questões|RF-04]] permite associar uma questão a "zero ou várias disciplinas, assuntos e subassuntos conforme o modelo definido"; o modelo conceitual já decidia que a associação a um nó inferior implica os ancestrais.

**Decisão:**
- A questão armazena apenas os nós **explicitamente escolhidos** (0..*), de qualquer nível.
- Os ancestrais são **derivados**, não armazenados.
- É **proibido** associar, na mesma questão, um nó e um ancestral dele (redundância).
- Nós de ramos diferentes, inclusive de Disciplinas diferentes, são permitidos.
- Questão sem classificação é válida ([[SRS#RF-05 — Questões sem classificação|RF-05]]).

**Exemplo:** `{Subassunto "Crase", Assunto "Licitações"}` é válido (ramos diferentes). `{Subassunto "Crase", Assunto "Gramática"}` é inválido se "Crase" pertence a "Gramática".

**Justificativa:** evita contagem dupla nas estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) e mantém uma única fonte para a hierarquia.

**Consequências:** validar redundância exige conhecer a hierarquia, então essa regra fica no serviço de domínio `ClassificationPolicy`, não dentro do agregado `Question`.

---

### D-05 — Edição de questões já utilizadas

**Contexto:** a R-05 determina que a edição altera a questão original; questões são referenciadas por tentativas e estatísticas.

**Decisão:**
- A R-05 é mantida: editar altera a própria `Question`, preservando a identidade.
- Ao apresentar uma questão numa tentativa, o contexto de Tentativa registra um **snapshot** (`QuestionSnapshot`) com o conteúdo apresentado, o gabarito e a explicação — o que [[SRS#RF-29 — Registro completo da tentativa|RF-29]] já exige ("questão apresentada", "resposta correta", "explicação apresentada").
- Correções e resultados históricos usam o snapshot, nunca a versão atual da questão.

**Consequências:** o contrato `QuestionSnapshot` é definido no modelo tático deste recorte e consumido pela futura modelagem de Tentativa. Se o snapshot também deve guardar a classificação temática da época fica em aberto (PA-02 do modelo tático).

**Alternativas descartadas:** versionar a questão a cada edição estrutural; bloquear a edição de questões já usadas.

---

### D-06 — Exclusão de nós com descendentes ou questões

**Decisão:**
- Mover um nó (Disciplina, Assunto ou Subassunto) para a lixeira move **em cascata** todos os descendentes ativos, numa única operação identificada por um lote (`TrashBatchId`).
- Questões **não** são excluídas.
- Enquanto um nó estiver na lixeira, as associações de questões a ele são **preservadas, mas ignoradas**: a classificação efetiva considera apenas nós ativos. Uma questão cujas associações apontam todas para nós na lixeira é tratada como sem classificação ([[SRS#RF-05 — Questões sem classificação|RF-05]]).
- Restaurar o nó restaura os descendentes do **mesmo lote**; as associações voltam a valer. Descendentes que já estavam na lixeira antes (outro lote) continuam lá.
- Restaurar um nó cujo pai está na lixeira **não é permitido**: o pai deve ser restaurado primeiro.
- A exclusão permanente de um nó remove as associações das questões a ele.

**Justificativa:** [[SRS#RF-138 — Lixeira|RF-138]], [[SRS#RN-17 — Lixeira|RN-17]] e [[SRS#RF-05 — Questões sem classificação|RF-05]]. O lote evita que a restauração ressuscite filhos que o usuário excluiu individualmente antes.

**Alternativa descartada:** bloquear a exclusão enquanto houver filhos ou questões associadas.
~~~~

- [ ] **Step 2: Verificar os 6 headings**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-organizacao-conhecimento.md" -Pattern "^### D-0[1-6] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6`

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md
git commit -m "docs: record modeling decisions D-01 to D-06 for knowledge organization"
```

---

### Task 2: Modelo de Domínio Tático

**Files:**
- Create: `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md`

**Interfaces:**
- Consumes: headings D-01..D-06 da Task 1 (arquivo `decisoes-organizacao-conhecimento`); headings do SRS.
- Produces (usados pelas Tasks 3–4): nome de arquivo `modelo-dominio-questoes`; tipos `Discipline`, `Subject`, `Subtopic`, `Question`, `QuestionContent`, `ApprovalStatus` (`Draft` | `Approved`), `LifecycleState`, `TrashBatchId`, `ThematicClassification`, `KnowledgeNodeRef`, `QuestionSnapshot`; serviços `KnowledgeHierarchyPolicy`, `ClassificationPolicy`; porta `KnowledgeNodeReader`; invariantes `K-01`..`K-07` e `Q-01`..`Q-11`; pendências `PA-01`..`PA-03`; heading `## 9. Pendências remanescentes`.

- [ ] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
| `SingleChoice` | `prompt`, `options: ChoiceOption[]`, `correctOptionId` | `prompt` não vazio; no mínimo 2 opções; ids de opção únicos; texto de opção não vazio; `correctOptionId` existe em `options`. |
| `MultipleChoice` | `prompt`, `options: ChoiceOption[]`, `correctOptionIds` | Mesmas regras de opções; `correctOptionIds` não vazio, sem repetição, todos existentes em `options`. |
| `TrueFalse` | `prompt`, `answer: boolean` | `prompt` não vazio; `answer` obrigatório. |
| `OpenEnded` | `prompt`, `expectedAnswer` | `prompt` e `expectedAnswer` não vazios (gabarito não nulo — invariante já registrada no [[modelo-conceitual]] §9). |

`ChoiceOption` = `{ id, text }`.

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

- **PA-01 — Níveis de dificuldade:** valores e semântica de `DifficultyLevel` ([[SRS#RF-11 — Dificuldade|RF-11]], [[SRS#RN-19 — Dificuldade|RN-19]]). Precisa ser decidido antes de modelar a recuperação de pontos fracos.
- **PA-02 — Classificação no snapshot:** decidir se `QuestionSnapshot` também guarda a classificação temática da época, o que afeta como as estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) reagem a uma reclassificação. Resolver na modelagem de Tentativa/Desempenho.
- **PA-03 — Critério de duplicidade na importação:** o que torna duas questões "possivelmente duplicadas" ([[SRS#RF-134 — Detecção de duplicidade|RF-134]]). Resolver na modelagem de importação.

## 10. Próximo passo

Com os agregados deste recorte definidos, o próximo artefato é o **mapa de Bounded Contexts** (seção 10 de [[organizacao-conhecimento]]), usando o contrato da seção 7 como primeira fronteira entre Questões e Simulado/Tentativa.
~~~~

- [ ] **Step 2: Verificar seções e ausência de `Rejeitado` como estado**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-questoes.md" -Pattern "^## " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-questoes.md" -Pattern "Draft, Approved, Rejected|Rascunho, Aprovado, Rejeitado|Draft \| Approved \| Rejected" -Encoding UTF8
```
Expected: `10` na primeira linha; a segunda não retorna nada.

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-questoes.md
git commit -m "docs: add tactical domain model for knowledge organization and questions"
```

---

### Task 3: Propagar decisões ao modelo conceitual

**Files:**
- Modify: `docs/StudyApp/modeling/domain/modelo-conceitual.md` (linhas 46, 51–52, 62, 65, 71–72, 80–83, 131–132 e final do arquivo)

**Interfaces:**
- Consumes: headings D-01..D-06 (Task 1); arquivo `modelo-dominio-questoes` (Task 2).
- Produces: modelo conceitual sem contradições com D-01..D-06.

- [ ] **Step 1: Aplicar as substituições (texto exato)**

1. Linha 46:
   - De: `| **ApprovalStatus** | Representa o estado (Rascunho, Aprovado, Rejeitado) decorrente da [[SRS#RN-06 — Questões geradas|RN-06]]. |`
   - Para: `| **ApprovalStatus** | Representa o estado (Rascunho, Aprovado) decorrente da [[SRS#RN-06 — Questões geradas\|RN-06]]. A rejeição não é um estado: move a questão para a lixeira ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]]). |`
2. Linhas 51–52:
   - De: `| Assunto | Pertence a | Disciplina | 1:1 | Subordinação obrigatória do tema maior. |`
   - Para: `| Assunto | Pertence a | Disciplina | N:1 | Cada Assunto pertence a exatamente uma Disciplina; uma Disciplina tem 0..* Assuntos ([[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]]). |`
   - De: `| Subassunto | Pertence a | Assunto | 1:1 | Subordinação hierárquica. |`
   - Para: `| Subassunto | Pertence a | Assunto | N:1 | Cada Subassunto pertence a exatamente um Assunto; um Assunto tem 0..* Subassuntos ([[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]]). |`
3. Linha 62:
   - De: `| R-04 | Descarte de Rascunho | Questão | Decisão de Modelagem |`
   - Para: `| R-04 | Rejeição de Rascunho vai para a Lixeira | Questão, ApprovalStatus | [[SRS#RF-138 — Lixeira\|RF-138]], [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] |`
4. Linha 65:
   - De: `* **R-04**: Rascunhos rejeitados são destruídos permanentemente, sem passar pela lixeira.`
   - Para: `* **R-04**: Rejeitar um rascunho o move para a lixeira, como qualquer exclusão; restaurado, ele volta como Rascunho ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]], revoga a versão anterior desta regra).`
5. Linhas 71–72:
   - De: `3. **Aprovação de Questões Rascunho ([[SRS#RN-06 — Questões geradas|RN-06]]):** Ao rejeitar uma questão gerada por IA, ela é destruída permanentemente, não sendo enviada para a lixeira.`
   - Para: `3. **Aprovação de Questões Rascunho ([[SRS#RN-06 — Questões geradas|RN-06]]):** Ao rejeitar uma questão gerada por IA, ela é enviada para a lixeira ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]]).`
   - De: `4. **Edição Pós-Uso:** Alterar o conteúdo (`QuestionContent`) de uma questão já resolvida altera o registro original na base.`
   - Para: `4. **Edição Pós-Uso:** Alterar o conteúdo (`QuestionContent`) de uma questão já resolvida altera o registro original na base; a Tentativa preserva o que foi apresentado por meio de um snapshot ([[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas|D-05]]).`
6. Linhas 80–83 — substituir o bloco inteiro do `Aggregate: KnowledgeTree` (do marcador `* **Aggregate: KnowledgeTree (Árvore de Conhecimento)**` até o fim da linha `* **Motivo da fronteira (Candidato a revisão)**: …`) por:
   ```markdown
   * **Aggregate: KnowledgeTree (Árvore de Conhecimento)** — **descartado.**
     * Disciplina, Assunto e Subassunto passaram a ser agregados independentes, com referência ao pai por ID ([[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia|D-02]]). Ver [[modelo-dominio-questoes]].
   ```
7. Linhas 131–132 (diagrama):
   - De: `    Disciplina "1" *-- "0..*" Assunto : contains`
   - Para: `    Assunto "0..*" --> "1" Disciplina : pertence a`
   - De: `    Assunto "1" *-- "0..*" Subassunto : contains`
   - Para: `    Subassunto "0..*" --> "1" Assunto : pertence a`
8. Final do arquivo — acrescentar após o bloco Mermaid:
   ```markdown

   ## 12. Refinamento posterior
   Este modelo conceitual foi refinado em [[modelo-dominio-questoes]], aplicando as decisões de [[decisoes-organizacao-conhecimento]].
   ```

- [ ] **Step 2: Verificar que as formulações revogadas sumiram**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-conceitual.md" -Pattern "destruída permanentemente|destruídos permanentemente|Rejeitado\)|\| 1:1 \||\*-- ""0\.\.\*"" Assunto|Candidato a revisão" -Encoding UTF8
```
Expected: nenhuma saída.

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-conceitual.md
git commit -m "docs: align conceptual model with decisions D-01 to D-06"
```

---

### Task 4: Propagar decisões aos casos de uso

**Files:**
- Modify: `docs/StudyApp/modeling/usecases/organizacao-conhecimento.md` (linhas 118, 166, 297, 308, 430, 437–459, 465). Arquivo usa CRLF — preservar.

**Interfaces:**
- Consumes: headings D-01..D-06 (Task 1); arquivo `modelo-dominio-questoes` e heading `## 9. Pendências remanescentes` (Task 2).
- Produces: casos de uso sem contradições com D-01..D-06 e com a seção 9 fechada.

- [ ] **Step 1: Aplicar as substituições (texto exato)**

1. Linha 118:
   - De: `**Observação de modelagem:** o modelo conceitual considera Disciplina como candidata a raiz do agregado `KnowledgeTree`, mas essa fronteira ainda deve ser validada pelos casos de uso e pelas regras de exclusão.`
   - Para: `**Observação de modelagem:** Disciplina é um agregado independente ([[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia|D-02]]). Excluí-la envia a Disciplina e seus descendentes para a lixeira, sem excluir questões ([[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões|D-06]]).`
2. Linha 166:
   - De: `**Observação:** o DRS exige a existência de subassuntos, mas não detalha regras adicionais de exclusão, portanto essas regras permanecem pendentes de modelagem.`
   - Para: `**Observação:** a exclusão de subassuntos segue [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões|D-06]].`
3. Linha 297:
   - De: `6. Em caso de rejeição, o sistema destrói permanentemente o rascunho.`
   - Para: `6. Em caso de rejeição, o sistema move o rascunho para a lixeira.`
4. Linha 308:
   - De: `**Decisão de modelagem existente:** rejeitar um rascunho de IA não o envia para a lixeira.`
   - Para: `**Decisão de modelagem:** rejeitar um rascunho de IA o envia para a lixeira; restaurado, ele volta como Rascunho ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]]).`
5. Linha 430:
   - De: `5. Rascunhos rejeitados por IA são destruídos permanentemente.`
   - Para: `5. Rascunhos de IA rejeitados vão para a lixeira ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]]).`
6. Linhas 437–459 — substituir a seção 9 inteira (do heading `## 9. Pontos em aberto para o próximo refinamento` até o fim do parágrafo de `### 9.5 Edição de questões já utilizadas`, imediatamente antes de `## 10. Próximo artefato de modelagem`) por:
   ```markdown
   ## 9. Pontos em aberto para o próximo refinamento

   Os pontos registrados nesta seção foram resolvidos em 2026-10-27:

   | Ponto | Resolução |
   |---|---|
   | 9.1 Cardinalidades da hierarquia | [[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]] |
   | 9.2 Agregado da árvore de conhecimento | [[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia\|D-02]] |
   | 9.3 Estado definitivo da questão aprovada | [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] |
   | 9.4 Classificação múltipla | [[decisoes-organizacao-conhecimento#D-04 — Classificação temática múltipla\|D-04]] |
   | 9.5 Edição de questões já utilizadas | [[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas\|D-05]] |
   | Exclusão de nós com descendentes (UC-01 a UC-03) | [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]] |

   As pendências que restam estão em [[modelo-dominio-questoes#9. Pendências remanescentes]].
   ```
7. Linha 465:
   - De: `1. **Agregados e invariantes**, validando principalmente `Question` e `KnowledgeTree`.`
   - Para: `1. ~~**Agregados e invariantes**, validando principalmente `Question` e `KnowledgeTree`.~~ Concluído em [[modelo-dominio-questoes]].`

- [ ] **Step 2: Verificar que as formulações revogadas sumiram e o CRLF foi preservado**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\organizacao-conhecimento.md" -Pattern "destrói permanentemente|destruídos permanentemente|não o envia para a lixeira|### 9\.[1-5]" -Encoding UTF8
git diff --stat docs/StudyApp/modeling/usecases/organizacao-conhecimento.md
```
Expected: o `Select-String` não retorna nada; o `git diff --stat` mostra poucas dezenas de linhas alteradas (não o arquivo inteiro — se mostrar ~478 linhas, o fim de linha foi convertido e precisa ser restaurado para CRLF).

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/organizacao-conhecimento.md
git commit -m "docs: close section 9 open points in knowledge organization use cases"
```

---

### Task 5: Validação cruzada de links

**Files:**
- Read: os quatro arquivos das Tasks 1–4 e `docs/StudyApp/requirements/SRS.md`.

**Interfaces:**
- Consumes: todos os artefatos anteriores.
- Produces: confirmação de que nenhum wikilink aponta para heading inexistente.

- [ ] **Step 1: Rodar o verificador de wikilinks**

Run:
```powershell
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-organizacao-conhecimento' = 'docs\StudyApp\decisions\decisoes-organizacao-conhecimento.md'
  'modelo-dominio-questoes' = 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\decisions\decisoes-organizacao-conhecimento.md', 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md', 'docs\StudyApp\modeling\domain\modelo-conceitual.md', 'docs\StudyApp\modeling\usecases\organizacao-conhecimento.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: última linha `links quebrados: 0`, sem linhas `QUEBRADO`.

- [ ] **Step 2: Corrigir eventuais links quebrados**

Para cada linha `QUEBRADO`, copiar o heading exato do arquivo-alvo (atenção ao travessão `—`) e corrigir o link no arquivo indicado. Rodar o Step 1 de novo até `links quebrados: 0`.

- [ ] **Step 3: Commit (somente se o Step 2 alterou algo)**

```powershell
git add docs/StudyApp
git commit -m "docs: fix broken wikilinks in domain modeling documents"
```
