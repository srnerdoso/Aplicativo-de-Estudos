# Mapa de Contextos Delimitados (Context Map)

## 1. Objetivo e escopo

Este documento estabelece o **Mapa de Contextos Delimitados (*Context Map*)** do StudyApp conforme [[SRS#DR-03 — Modelagem formal seletiva|DR-03]] e a seção 27 do [[SRS]] ("limites entre módulos"), conectando o modelo já consolidado em [[modelo-dominio-questoes]] aos demais módulos do sistema.

Objetivos:
- Responder se *Organização do Conhecimento* e *Questões* permanecem juntos ou separados;
- Delimitar todos os Bounded Contexts do aplicativo;
- Definir a linguagem ubíqua própria de cada contexto quando um mesmo termo muda de papel;
- Especificar os padrões de integração DDD (*Shared Kernel*, *Customer-Supplier*, *Published Language*, *Anti-Corruption Layer*) entre os contextos.

## 2. Decisão de fronteira: Conhecimento e Questões

Conforme validado em [[modelo-dominio-questoes]] e [[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia|D-02]]:
- `Discipline`, `Subject` e `Subtopic` são agregados independentes de `Question`, mas **permanecem no mesmo Bounded Context (`BC-01 — Conhecimento e Questões`)** no domínio lógico, organizados nos submódulos `domain/subject/` e `domain/question/` previstos na seção 18.2 do [[SRS]].
- **Motivo:** a invariante de classificação temática (`Q-07` a `Q-09`) e o serviço `ClassificationPolicy` operam diretamente sobre `KnowledgeNodeRef` e `ThematicClassification` com a mesma linguagem ubíqua de autoria e catalogação. Separar em dois Bounded Contexts distintos exigiria tradução desnecessária entre conceitos que mudam juntos na curadoria do banco de estudos.

## 3. Catálogo de Bounded Contexts

| ID | Bounded Context | Tipo DDD | Requisitos principais | Agregados / Conceitos centrais |
|---|---|---|---|---|
| `BC-01` | **Conhecimento e Questões** (`subject` + `question`) | Core Domain | [[SRS#RF-01 — Gerenciamento de disciplinas\|RF-01]] a [[SRS#RF-14 — Origem da questão\|RF-14]], [[SRS#RN-06 — Questões geradas\|RN-06]] | `Discipline`, `Subject`, `Subtopic`, `Question`, `QuestionContent`, `ThematicClassification` |
| `BC-02` | **Avaliação: Simulados e Tentativas** (`simulation`) | Core Domain | [[SRS#RF-15 — Criação de simulados\|RF-15]] a [[SRS#RF-33 — Comparação de tentativas\|RF-33]], [[SRS#RN-01 — Independência das tentativas\|RN-01]] a [[SRS#RN-05 — Resposta aberta\|RN-05]] | `Simulation`, `SelectionCriteria`, `Attempt`, `QuestionResponse`, `AnswerRevision`, `QuestionSnapshot` |
| `BC-03` | **Desempenho e Pontos Fracos** (`study` / `analytics`) | Core Domain | [[SRS#RF-34 — Consulta histórica\|RF-34]] a [[SRS#RF-53 — Dashboard\|RF-53]], [[SRS#RN-18 — Recuperação\|RN-18]] a [[SRS#RN-21 — Dados derivados\|RN-21]] | `WeakPoint`, `RecoveryTracker`, `WeakPointFactorWeights`, `PerformanceSummary`, `EvolutionSeries` |
| `BC-04` | **Materiais de Estudo e RAG Local** (`rag`) | Supporting Domain | [[SRS#RF-79 — Materiais\|RF-79]] a [[SRS#RF-92 — Contexto adaptativo\|RF-92]], [[SRS#RN-08 — Material único\|RN-08]] a [[SRS#RN-10 — Exclusão de material\|RN-10]] | `StudyMaterial`, `MaterialVersion`, `RAGIndex`, `DocumentChunk`, `RAGReference`, `IndexingJob` |
| `BC-05` | **Orquestração de IA e Skills** (`ai`) | Supporting Domain | [[SRS#RF-54 — Gemini\|RF-54]] a [[SRS#RF-78 — Falha do provedor\|RF-78]], [[SRS#RN-11 — Contexto mínimo\|RN-11]] a [[SRS#RN-14 — Permissões\|RN-14]] | `OrchestratorAgent`, `SpecialistAgent`, `Skill`, `SkillManifest`, `Conversation`, `ContextBundle` |
| `BC-06` | **Ciclo de Vida, Importação/Exportação e Backup** (`lifecycle`) | Supporting Domain | [[SRS#RF-109 — Backup automático\|RF-109]] a [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-133 — Importação\|RF-133]] a [[SRS#RF-140 — Restauração da lixeira\|RF-140]], [[SRS#RN-17 — Lixeira\|RN-17]], [[SRS#RN-22 — Backup\|RN-22]] a [[SRS#RN-25 — Pré-restauração\|RN-25]] | `TrashEntry`, `TrashBatchId`, `ImportSession`, `DuplicateCandidate`, `BackupSnapshot` |
| `BC-07` | **Sincronização Multi-Dispositivo** (`sync`) | Generic / Supporting | [[SRS#RF-93 — Dados sincronizados\|RF-93]] a [[SRS#RF-108 — Desconexão Google\|RF-108]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]], [[SRS#RN-16 — Conflitos\|RN-16]], [[SRS#RN-27 — Google\|RN-27]], [[SRS#RN-28 — Conta única\|RN-28]] | `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `MergeResolution`, `SyncSession` |
| `BC-08` | **Configurações, Segurança e Identidade Local** (`settings` + `security`) | Generic Subdomain | [[SRS#RF-117 — Configurações\|RF-117]] a [[SRS#RF-124 — Identidade Google\|RF-124]], [[SRS#RN-07 — Credenciais\|RN-07]], [[SRS#RN-26 — Configurações locais\|RN-26]] | `SyncedSettings`, `LocalDeviceSettings`, `SecurityPolicy`, `CredentialVaultRef`, `GoogleIdentity` |

## 4. Diagrama do Context Map

```mermaid
flowchart TB
    subgraph SK["Shared Kernel (Tipos Base)"]
        SK1["LifecycleState / TrashBatchId / KnowledgeNodeRef / DifficultyLevel"]
    end

    BC01["BC-01: Conhecimento e Questões<br/>(Core Domain)"]
    BC02["BC-02: Simulados e Tentativas<br/>(Core Domain)"]
    BC03["BC-03: Desempenho e Pontos Fracos<br/>(Core Domain)"]
    BC04["BC-04: Materiais e RAG Local<br/>(Supporting)"]
    BC05["BC-05: Orquestração de IA e Skills<br/>(Supporting)"]
    BC06["BC-06: Ciclo de Vida, Import/Export e Backup<br/>(Supporting)"]
    BC07["BC-07: Sincronização Multi-Dispositivo<br/>(Generic/Supporting)"]
    BC08["BC-08: Configurações e Segurança<br/>(Generic)"]

    EXT_AI["Provedor Externo de IA<br/>(Google Gemini)"]
    EXT_SYNC["Provedor Externo de Nuvem<br/>(Google Drive)"]

    BC01 -->|Published Language: QuestionSnapshot + Questões Elegíveis| BC02
    BC02 -->|Domain Events: AttemptCompleted / AttemptRecalculated| BC03
    BC03 -->|Customer-Supplier: WeakPointIds + Histórico de Erros| BC02
    BC01 -->|Published Language: KnowledgeNodeRef / Hierarchy| BC03
    BC01 -->|Published Language: KnowledgeNodeRef / QuestionId| BC04
    BC04 -->|Customer-Supplier: Chunks + RAGReference| BC05
    BC01 <-->|Customer-Supplier: Rascunhos IA + Contexto de Questão| BC05
    BC02 <-->|Customer-Supplier: Avaliação de Resposta Aberta| BC05
    BC03 -->|Published Language: Resumo de Desempenho| BC05
    BC06 -->|Coordena Lixeira / Importação / Exportação| BC01
    BC06 -->|Coordena Lixeira / Exportação| BC02
    BC06 -->|Coordena Lixeira / Exportação| BC04
    BC07 -->|Sincroniza Entidades + Tombstones + Conflitos| BC01
    BC07 -->|Sincroniza Entidades + Tombstones + Conflitos| BC02
    BC07 -->|Sincroniza Materiais / Conversas / Skills / Configs| BC04
    BC07 -->|Sincroniza Conversas / Skills| BC05
    BC07 -->|Sincroniza SyncedSettings| BC08
    BC05 -->|ACL: AIProvider| EXT_AI
    BC07 -->|ACL: SyncProvider| EXT_SYNC
```

## 5. Shared Kernel (Núcleo Compartilhado Mínimo)

Para evitar duplicação acidental de conceitos transversais, um **Shared Kernel estritamente mínimo e livre de infraestrutura** é compartilhado entre os contextos de domínio:

| Tipo no Shared Kernel | Definido originalmente em | Consumidores | Regra de estabilidade |
|---|---|---|---|
| `KnowledgeNodeRef` (`{ kind, id }`) | [[modelo-dominio-questoes]] §5.2 | `BC-01`, `BC-02`, `BC-03`, `BC-04`, `BC-05` | Imutável; identifica qualquer nó da árvore temática sem acoplar às entidades `Discipline`/`Subject`/`Subtopic`. |
| `LifecycleState` (`Active \| Trashed`) e `TrashBatchId` | [[modelo-dominio-questoes]] §4.4 | `BC-01`, `BC-02`, `BC-04`, `BC-05`, `BC-06`, `BC-07` | Governado pela máquina de estados de lixeira ([[SRS#RF-138 — Lixeira\|RF-138]], [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões\|D-06]]). |
| `DifficultyLevel` (`Easy \| Medium \| Hard`) | `BC-01` / `BC-03` | `BC-01`, `BC-02`, `BC-03`, `BC-05` | Escala única para questões, filtros de simulado e ponderação de recuperação. |
| `EntityId` / `Timestamp` | Primitivos de domínio | Todos | Value objects puros de identificação e instante temporal (UTC ISO-8601). |

## 6. Tradução de Conceitos entre Contextos (Polissemia Controlada)

Um mesmo conceito do mundo real assume representações diferentes conforme o Bounded Context:

| Conceito | Em `BC-01` (Conhecimento e Questões) | Em `BC-02` (Simulados e Tentativas) | Em `BC-03` (Desempenho e Pontos Fracos) | Em `BC-07` (Sincronização) |
|---|---|---|---|---|
| **Questão** | Agregado mutável `Question` (suporta edição *in-place*, aprovação de rascunho e reclassificação). | `QuestionSnapshot` imutável dentro de `Attempt` ([[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas\|D-05]]) e referência `QuestionId` na definição do `Simulation`. | Unidade de observação estatística agregada por dimensões temáticas, tipo e dificuldade ([[SRS#RF-36 — Dimensões estatísticas\|RF-36]]). | `SyncItemDescriptor` versionado sujeito a detecção de conflito e tombstone. |
| **Disciplina / Assunto / Subassunto** | Agregados `Discipline`, `Subject`, `Subtopic` com regras de irmandade e cascata de lixeira. | Critérios de filtro e mistura (`allowMixedDisciplines`, `allowMixedSubjects` — [[SRS#RF-19 — Mistura de disciplinas\|RF-19]], [[SRS#RF-20 — Mistura de assuntos\|RF-20]]). | Dimensões hierárquicas de agregação de acurácia, evolução e identificação de `WeakPoint`. | Entidades sincronizáveis com resolução de colisão de nomes via `_copy_n` ([[SRS#RF-103 — Cópias incrementadas\|RF-103]]). |

## 7. Contratos e Padrões de Integração entre Contextos

| Upstream (Fornecedor) | Downstream (Consumidor) | Padrão DDD | Contrato de Integração |
|---|---|---|---|
| `BC-01` (Questões) | `BC-02` (Simulados) | *Customer-Supplier* + *Published Language* | Porta `EligibleQuestionQueryPort` (retorna apenas questões `Approved` e `Active` — invariante `Q-11`) e fábrica de `QuestionSnapshot` ([[modelo-dominio-questoes]] §7.2). |
| `BC-02` (Tentativas) | `BC-03` (Desempenho) | *Published Language* (Eventos) | Eventos `AttemptCompleted`, `AttemptAnswerAmended` ([[SRS#RN-03 — Alteração posterior\|RN-03]]) e `AttemptTrashed`/`AttemptDeleted` ([[SRS#RF-49 — Exclusão de tentativa\|RF-49]], [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]]). |
| `BC-03` (Desempenho) | `BC-02` (Simulados) | *Customer-Supplier* | Porta `StudyHistoryQueryPort` fornecendo questões erradas, questões inéditas e nós classificados como `WeakPoint` para seleção automática ([[SRS#RF-18 — Critérios de seleção\|RF-18]], [[SRS#RF-44 — Simulado de recuperação\|RF-44]]). |
| `BC-04` (Materiais/RAG) | `BC-05` (IA e Skills) | *Customer-Supplier* | Porta `RAGRetrievalPort` retornando chunks ranqueados com `RAGReference` (documento, página, seção — [[SRS#RF-91 — Referências RAG\|RF-91]]). |
| `BC-05` (IA e Skills) | `BC-01` e `BC-02` | *Customer-Supplier* | `BC-05` entrega questões geradas que entram obrigatoriamente via `Question.createFromAI()` (`Draft`, [[SRS#RN-06 — Questões geradas\|RN-06]]) e avaliações de resposta aberta com identificação do modelo ([[SRS#RN-05 — Resposta aberta\|RN-05]]) sujeitas a revisão do usuário ([[SRS#RF-75 — Revisão de correção\|RF-75]]). |
| `BC-06` (Ciclo de Vida) | `BC-01`, `BC-02`, `BC-04`, `BC-05` | *Open Host Service* | Serviço de aplicação de Lixeira (`TrashApplicationService`), Importação (`QuestionImportService`) e Backup (`LocalBackupService`). |
| `BC-07` (Sincronização) | Todos os contextos sincronizáveis | *Published Language* | Sincroniza exclusivamente os dados de [[SRS#RF-93 — Dados sincronizados\|RF-93]]; **exclui** estatísticas, pontos fracos e índices RAG por serem dados derivados reconstruíveis ([[SRS#RN-21 — Dados derivados\|RN-21]]) e **exclui** credenciais e configurações locais ([[SRS#RN-07 — Credenciais\|RN-07]], [[SRS#RN-26 — Configurações locais\|RN-26]]). |
| Provedores Externos (Gemini / Google Drive) | `BC-05` e `BC-07` | *Anti-Corruption Layer (ACL)* | Portas `AIProvider` (`GeminiProvider`) e `SyncProvider` (`GoogleDriveSyncProvider`) na camada `infrastructure/`, impedindo vazamento de SDKs externos para o domínio ([[SRS]] §21, §25). |

## 8. Mapeamento para a Estrutura Arquitetural (`src/`)

Refinando a organização preliminar da seção 18.2 do [[SRS]]:

```text
src/
├── domain/
│   ├── shared/          # Shared Kernel (KnowledgeNodeRef, LifecycleState, TrashBatchId, DifficultyLevel)
│   ├── subject/         # BC-01 (Discipline, Subject, Subtopic, KnowledgeHierarchyPolicy)
│   ├── question/        # BC-01 (Question, QuestionContent, ClassificationPolicy, QuestionSnapshot)
│   ├── simulation/      # BC-02 (Simulation, Attempt, AnswerRevision, SelectionCriteria)
│   ├── study/           # BC-03 (WeakPoint, RecoveryTracker, PerformanceSummary)
│   ├── material/        # BC-04 (StudyMaterial, MaterialVersion, RAGReference)
│   ├── ai/              # BC-05 (Skill, SkillManifest, Conversation, ContextBundle)
│   ├── lifecycle/       # BC-06 (TrashEntry, ImportSession, BackupSnapshot)
│   ├── sync/            # BC-07 (SyncItemDescriptor, Tombstone, SyncConflict)
│   └── settings/        # BC-08 (SyncedSettings, LocalDeviceSettings, SecurityPolicy)
├── application/         # Casos de uso e orquestração transacional por contexto
├── infrastructure/      # Adaptadores SQLite, Gemini (AIProvider), Google Drive (SyncProvider), RAG local, Keystore/Tauri
└── presentation/        # Interface React multiplataforma (Desktop e Android)
```

## 9. Rastreabilidade e Próximos Passos

Este Context Map fecha o item 2 da seção 10 de [[organizacao-conhecimento]] e serve como contrato estrutural para os modelos táticos de:
1. Simulados e Tentativas (`BC-02`);
2. Desempenho e Pontos Fracos (`BC-03`);
3. Materiais e RAG Local (`BC-04`);
4. IA, Agentes e Skills (`BC-05`);
5. Ciclo de Vida, Importação/Exportação e Backup (`BC-06`);
6. Sincronização Multi-Dispositivo (`BC-07`);
7. Arquitetura Técnica, SQLite, Segurança e UI (`BC-08` e infraestrutura).
