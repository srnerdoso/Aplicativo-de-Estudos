# Especificação de Design de Implementação — StudyApp (Fases 2 e 3)

**Data:** 2026-10-29  
**Status:** Validado via Brainstorming  
**Escopo:** Arquitetura de Implementação, Ponte IPC Rust/TypeScript, Design System UI/UX Pro Max e Decomposição em 12 Planos Modulares (Ondas 0 a 4)  
**Rastreabilidade:** `BC-01`..`BC-08` • 40 Decisões Formais (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`) • 62 Casos de Uso (`UC-01`..`UC-62`) • 91 Invariantes (`K-01`..`Y-12`) • 17 Tabelas SQLite

---

## 1. Contexto e Objetivo

O **StudyApp** possui 100% da sua Fase 1 (Especificação de Requisitos e Modelagem DDD Tática) concluída e auditada nos 27 documentos de `docs/StudyApp/`. O diretório `app/` encontra-se atualmente no estado inicial de *scaffold* Tauri 2 + React 19 + TypeScript + Vite.

Esta Especificação de Design define a arquitetura executável de transição para as **Fases 2 (Bootstrap Arquitetural) e 3 (Implementação Incremental em TDD)**, estabelecendo:
1. A estrutura física de diretórios e fronteiras de módulos em TypeScript (`app/src/`) e Rust (`app/src-tauri/`).
2. O protocolo transacional `UnitOfWork` sobre Tauri IPC com `TransactionToken` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`) e adaptadores duplos (`InMemory` para TDD no Vitest e `TauriSqlite` para produção).
3. A arquitetura do Design System e Experiência do Usuário guiada pelo **UI/UX Pro Max** e por `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`.
4. A decomposição do sistema em **12 Planos Modulares de Implementação** distribuídos em **5 Ondas de Dependência**, permitindo execução paralela segura por agentes ou desenvolvedores.

---

## 2. Guardrails Arquiteturais Inegociáveis (Hard Gates)

Toda implementação nos 12 planos deve respeitar estritamente os 5 guardrails do projeto:

1. **Guardrail 1 — Pureza Absoluta da Camada de Domínio (`app/src/domain/`):**
   * Contém exclusivamente TypeScript puro (Agregados, Entidades, Value Objects imutáveis, Eventos de Domínio, Políticas/Serviços de Domínio, Exceções e Portas `interface`).
   * **Proibido importar:** `@tauri-apps/*`, `react`, `react-dom`, `zustand`, `zod`, bibliotecas de UI, clientes HTTP (`fetch`/`axios`), SDKs de IA ou módulos de I/O.
   * Verificado automaticamente por teste de arquitetura (`app/src/domain/__tests__/arch-purity.test.ts`).

2. **Guardrail 2 — Controle Transacional Explícito via `IUnitOfWork`:**
   * Todo Caso de Uso de escrita executa dentro de `uow.begin()` → mutação de agregados → `uow.commit()` (ou `uow.rollback()` em qualquer falha).
   * Eventos de domínio acumulados via `aggregate.addDomainEvent(...)` são despachados no `InProcessEventBus` **exclusivamente após** o sucesso de `uow.commit()`.

3. **Guardrail 3 — Segregação Estrita entre Estado Primário (14 Tabelas) e Estado Derivado (3 Tabelas):**
   * **14 Tabelas Primárias Sincronizáveis:** `disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`, `simulations`, `attempts`, `attempt_responses`, `answer_revisions`, `study_materials`, `skills`, `ai_conversations`, `sync_tombstones`, `sync_conflicts`. Possuem rastreamento causal (`sync_revision`, `sync_base_revision`, `sync_content_hash`, `updated_at`, `lifecycle_status`).
   * **3 Tabelas Derivadas Locais:** `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`. Nunca geram tombstones, nunca trafegam na sincronização nuvem e são 100% reconstruíveis localmente (`RN-21`).

4. **Guardrail 4 — Imutabilidade de Histórico de Simulados e Snapshots:**
   * Ao iniciar uma tentativa (`Attempt`), cada questão selecionada é congelada em `attempt_responses.question_snapshot_json` como um `QuestionSnapshot` imutável (`D-05`, `DS-02`, `RN-01`).
   * Edições futuras na questão original em `BC-01` jamais alteram tentativas passadas.
   * Correções pós-finalização geram registros *append-only* em `answer_revisions` (`RN-03`, `RN-04`).

5. **Guardrail 5 — Segurança, Anti-Spoiler (`AI-03`) e Staging de IA (`AI-05`):**
   * **AntiSpoilerPolicy (`AI-03`):** Enquanto houver tentativa `InProgress`, o orquestrador de IA omite gabaritos comentados e bloqueia resolução direta de questões da prova ativa.
   * **StagedOperation (`AI-05`):** Qualquer mutação gerada por IA nasce como rascunho temporário (`draft`), exigindo confirmação humana explícita.
   * **Cofre Nativo (`SEC-01`, `RN-07`):** Chaves Gemini e tokens OAuth 2.0 residem apenas no Keyring do SO via Rust (`keyring`), com redação automática em logs via `SensitiveContentRedactor`.

---

## 3. Topologia de Diretórios e Arquitetura de Componentes

```text
app/
├── src/
│   ├── domain/                          # Camada de Domínio Puro (Zero Frameworks/IO)
│   │   ├── shared/                      # AggregateRoot, ValueObject, DomainEvent, HLC, IUnitOfWork, IEventBus
│   │   ├── knowledge/                   # BC-01: Discipline, Subject, Subtopic, KnowledgeHierarchyPolicy (K-01..K-07)
│   │   ├── question/                    # BC-01: Question, QuestionContent, ThematicClassification, QuestionSnapshot (Q-01..Q-11)
│   │   ├── simulation/                  # BC-02: Simulation, SelectionCriteria, Attempt, QuestionResponse, AnswerRevision (S-01..S-06, A-01..A-12)
│   │   ├── analytics/                   # BC-03: WeakPointRecord, WeakPointScoringPolicy, RecoveryProgressionPolicy (P-01..P-10)
│   │   ├── rag/                         # BC-04: StudyMaterial, DocumentChunk, RAGReference, IndexingJob (M-01..M-10)
│   │   ├── ai/                          # BC-05: OrchestratorAgent, SpecialistAgent, Skill, AntiSpoilerPolicy, StagedOperation (AI-01..AI-12)
│   │   ├── lifecycle/                   # BC-06: TrashEntry, ImportSession, QuestionDuplicateDetector, BackupSnapshot (L-01..L-11)
│   │   ├── sync/                        # BC-07: SyncItemDescriptor, Tombstone, SyncConflict, SyncEngineService (Y-01..Y-12)
│   │   ├── settings/                    # BC-08: SyncedSettings, LocalDeviceSettings
│   │   └── security/                    # BC-08: SecurityPolicy, CredentialVaultRef, SensitiveContentRedactorPort
│   │
│   ├── application/                     # Camada de Aplicação (Casos de Uso UC-01..UC-62)
│   │   ├── common/                      # InProcessEventBus, InMemoryUnitOfWork, UseCaseResult, ApplicationError
│   │   ├── knowledge/                   # UC-01..UC-03 (Árvore Temática e Pré-requisitos DAG)
│   │   ├── question/                    # UC-04..UC-10 (Banco de Questões, Versionamento e Classificação)
│   │   ├── simulation/                  # UC-11..UC-20 (Simulados, Tentativas, Pausa, Revisão de Gabarito)
│   │   ├── analytics/                   # UC-21..UC-28 + AttemptFinishedProjectionHandler (Pontos Fracos e Recuperação)
│   │   ├── rag/                         # UC-29..UC-36 (Upload, Indexação ONNX/FTS5 e Consulta Híbrida RRF)
│   │   ├── ai/                          # UC-37..UC-46 (Chat Contextual, Agentes, Staging e Skills)
│   │   ├── lifecycle/                   # UC-47..UC-54 (Lixeira Cascata, Importação Dedup, Exportação e Backup)
│   │   ├── sync/                        # UC-55..UC-62 (Vínculo Google Drive, Ciclo Sync HLC e Resolução de Conflitos)
│   │   └── settings/                    # Gerenciamento de Preferências, Acessibilidade, PIN e Credenciais BYOK
│   │
│   ├── infrastructure/                  # Camada de Infraestrutura (Adaptadores Concretos)
│   │   ├── persistence/
│   │   │   ├── in-memory/               # Repositórios InMemory para TDD ultrarrápido de todos os BCs
│   │   │   └── sqlite/                  # TauriSqliteUnitOfWork + Repositórios SQLite mapeados às 17 tabelas
│   │   ├── tauri/                       # Cliente IPC tipado (Zod schemas) para comandos Rust
│   │   ├── ai/                          # GeminiApiAdapter, LocalToolExecutorAdapter
│   │   ├── rag/                         # TauriDocumentExtractorAdapter, TauriOnnxEmbeddingAdapter
│   │   ├── lifecycle/                   # JsonCsvTxtAnkiParsers, TauriZipBackupAdapter
│   │   ├── sync/                        # GoogleDriveSyncAdapter (OAuth 2.0 PKCE + appDataFolder + E2EE)
│   │   └── composition/                 # CompositionRoot (injeção de dependências e registro de EventHandlers)
│   │
│   └── presentation/                    # Camada de Apresentação (React 19 + Zustand + Tailwind v4 + Radix UI)
│       ├── design-system/               # Tokens CSS (Light/Dark/AAA), Primitivos Radix, Ícones Phosphor, Gráficos Acessíveis
│       ├── shell/                       # AppShell (Sidebar Desktop / BottomNav Android), ActiveAttemptBanner (RF-127)
│       ├── stores/                      # Zustand Stores desacopladas (invocam UseCases via CompositionRoot)
│       └── features/                    # Módulos visuais: knowledge, questions, simulations, analytics, rag, ai, lifecycle, sync, settings
│
└── src-tauri/                           # Core Nativo (Rust / Tauri 2)
    ├── migrations/
    │   └── V001__initial_schema.sql     # DDL das 14 tabelas primárias + 3 tabelas derivadas (incluindo FTS5)
    └── src/
        ├── lib.rs                       # Registro de comandos IPC e ciclo de vida do app
        ├── db/                          # SqliteDbManager, pragmas WAL, TransactionToken e comandos SQL parametrizados
        ├── security/                    # OS Keyring adapter, Argon2id PIN verifier, SensitiveContentRedactor
        ├── rag/                         # Extração PDF/EPUB/MD e inferência local ONNX (all-MiniLM-L6-v2 INT8)
        └── backup/                      # Empacotamento e verificação SHA-256 de snapshots ZIP/Zstd
```

---

## 4. Ponte Transacional IPC (`SqliteDbManager` + `TransactionToken`)

Para assegurar que os Casos de Uso em TypeScript coordenem transações atômicas reais (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`) sobre o `rusqlite` no Rust sem bloquear leituras concorrentes:

```mermaid
sequenceDiagram
    participant UC as UseCase (TypeScript)
    participant UoW as TauriSqliteUnitOfWork (TS)
    participant Repo as SqliteRepository (TS)
    participant IPC as SqliteDbManager (Rust)
    participant DB as SQLite (WAL Mode)
    participant Bus as InProcessEventBus (TS)

    UC->>UoW: await uow.begin()
    UoW->>IPC: invoke("db_begin_tx")
    IPC->>DB: BEGIN IMMEDIATE
    IPC-->>UoW: txId (UUID)
    UC->>Repo: await repo.save(aggregate)
    Repo->>IPC: invoke("db_execute", { txId, sql, params })
    IPC->>DB: INSERT / UPDATE (dentro de txId)
    DB-->>IPC: rowsAffected
    UC->>UoW: await uow.commit(events)
    UoW->>IPC: invoke("db_commit_tx", { txId })
    IPC->>DB: COMMIT
    IPC-->>UoW: ok
    UoW->>Bus: await eventBus.publishAll(events)
```

* **Proteção contra Transações Órfãs:** O `SqliteDbManager` em Rust mantém um *watchdog* de 5 segundos por `txId`; caso uma transação exceda o limite sem `commit`, executa `ROLLBACK` automático e libera o lock de escrita.
* **Pragmas Obrigatórios na Abertura de Conexão (`db/connection.rs`):**
  * `PRAGMA journal_mode = WAL;`
  * `PRAGMA synchronous = NORMAL;`
  * `PRAGMA foreign_keys = ON;`
  * `PRAGMA busy_timeout = 5000;`
  * `PRAGMA trusted_schema = OFF;`

---

## 5. Diretrizes de Design System e Experiência do Usuário (`UI/UX Pro Max`)

Alinhado às recomendações da skill `ui-ux-pro-max` e à seção 4 de `seguranca-observabilidade-ui.md`:

### 5.1 Paradigma Visual e Paleta Semântica Tripla
* **Estilo Combinado:** *Minimalism & Swiss Style* (clareza tipográfica para leitura prolongada de questões) + *Accessible & Ethical* (WCAG 2.1 AA como piso, 2.2 para alvos de toque/foco e modo de Alto Contraste AAA $\ge 7:1$) + *Data-Dense Dashboard* (painéis analíticos de `BC-03`).
* **Codificação Semântica Tripla (Cor + Ícone Vetorial + Rótulo Textual):** Nenhum estado depende exclusivamente de cor:
  * **Primário / Foco Cognitivo:** Índigo/Azul (`#2563EB` Light / `#60A5FA` Dark / `#93C5FD` AAA).
  * **Acerto / Ponto Recuperado:** Esmeralda (`#059669` Light / `#34D399` Dark) + ícone `CheckCircle` + badge `"Correta"` / `"Dominado"`.
  * **Erro / Ponto Fraco Crítico:** Carmesim (`#DC2626` Light / `#F87171` Dark) + ícone `WarningOctagon` + badge `"Incorreta"` / `"Crítico"`.
  * **Atenção / Em Revisão / Rascunho IA:** Âmbar (`#D97706` Light / `#FBBF24` Dark) + ícone `ClockCountdown` / `Sparkle` + badge `"Rascunho Staging"`.

### 5.2 Tipografia, Escala Elástica e Densidade
* **Famílias Tipográficas:**
  * Interface e Enunciados Padrão: `Plus Jakarta Sans` / `Inter`.
  * Modo de Alta Legibilidade (opcional nas configurações): `Lexend` / `Atkinson Hyperlegible`.
  * Cronômetros, Notas, Hashes e Tabelas Numéricas: `JetBrains Mono` com `font-variant-numeric: tabular-nums`.
* **Variáveis CSS Reativas (`LocalDeviceSettings` + `SyncedSettings`):**
  * `--app-font-scale`: ajustável em tempo real de `0.85` (`85%`) a `1.50` (`150%`) sem quebra de layout.
  * `--app-density-gap` e `--app-density-pad`: controlados pelos modos `compact`, `comfortable` (padrão) e `spacious`.

### 5.3 Ergonomia Multiplataforma (Desktop vs. Android) e Fluxos Críticos
* **Desktop (Windows/Linux/macOS):**
  * *Sidebar Rail* colapsável à esquerda (`240px` expandida / `64px` recolhida).
  * *Split-View* redimensionável durante estudo livre e revisão pós-prova (questão à esquerda; assistente IA / citação RAG à direita).
  * Atalhos nativos de teclado no Runner de Simulado: teclas `1`–`5` ou `A`–`E` selecionam alternativa, `←`/`→` navegam entre questões, `M` marca para revisão, `P` pausa a tentativa.
* **Android (Mobile/Tablet):**
  * *Bottom Navigation Bar* com 5 destinos principais e *Bottom Sheets* deslizantes para filtros, chat de IA e citações RAG.
  * Alvos de toque mínimos de $48 \times 48\text{dp}$ com espaçamento mínimo de `8px`.
* **Banner Persistente de Tentativa em Andamento (`RF-127`):**
  * Sempre que existir uma `Attempt` com status `InProgress` ou `Paused` e o usuário navegar para fora do Runner, o `ActiveAttemptBanner` permanece fixo no topo da janela exibindo o título do simulado, tempo restante e botão `"Retomar Simulado Agora"`.
* **Visualizações Analíticas Acessíveis (`BC-03`):**
  * Gráficos construídos com `Recharts` (linha temporal de evolução, barras empilhadas por disciplina, decomposição dos 5 fatores do ponto fraco) acompanhados obrigatoriamente de tabela HTML semântica (`sr-only` ou alternável em tela) para leitores de tela.

---

## 6. Decomposição nos 12 Planos de Implementação e 5 Ondas de Execução

Cada plano em `docs/superpowers/plans/` é autossuficiente, segue TDD estrito e possui fronteiras explícitas de arquivos e interfaces:

| Onda | Plano | Arquivo do Plano em `docs/superpowers/plans/` | Escopo Principal (BCs, UCs, Invariantes e Camadas) | Depende de |
|---|---|---|---|---|
| **Onda 0** | **Plano 01** | `2026-10-29-plan-01-shared-kernel-and-test-harness.md` | Shared Kernel (`AggregateRoot`, `DomainEvent`, `DomainException`, `KnowledgeNodeRef`, `LifecycleState`, `TrashBatchId`, `DifficultyLevel`, `HLC`, `IUnitOfWork`, `IEventBus`), `InProcessEventBus`, `InMemoryUnitOfWork` e teste `arch-purity.test.ts`. | Nenhum |
| **Onda 0** | **Plano 02** | `2026-10-29-plan-02-rust-core-sqlite-and-bc08-security-settings.md` | Rust `SqliteDbManager` (pragmas WAL, `TransactionToken`), migração `V001__initial_schema.sql` (17 tabelas + FTS5), `TauriSqliteUnitOfWork`, `BC-08` (`SyncedSettings`, `LocalDeviceSettings`, `SecureStoragePort` Keyring, Argon2id PIN, `SensitiveContentRedactor`). | Nenhum |
| **Onda 1** | **Plano 03** | `2026-10-29-plan-03-bc01-knowledge-and-questions.md` | `BC-01` Domínio (`K-01`..`K-07`, `Q-01`..`Q-11`), Grafo DAG de Pré-requisitos, `Question`, `QuestionSnapshot`, `UC-01`..`UC-10`, Repositórios `InMemory` e `Sqlite` (`disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`). | Planos 01, 02 |
| **Onda 1** | **Plano 04** | `2026-10-29-plan-04-bc02-simulations-and-attempts.md` | `BC-02` Domínio (`S-01`..`S-06`, `A-01`..`A-12`), `Simulation`, `SelectionCriteria`, `Attempt`, `QuestionResponse` (snapshot imutável), `AnswerRevision`, `AttemptComparisonService`, `UC-11`..`UC-20`, Repositórios `InMemory` e `Sqlite` (`simulations`, `attempts`, `attempt_responses`, `answer_revisions`). | Planos 01, 02, 03 |
| **Onda 1** | **Plano 05** | `2026-10-29-plan-05-bc03-analytics-and-weak-points.md` | `BC-03` Domínio (`P-01`..`P-10`), `WeakPointScoringPolicy` (5 fatores: $F_{\text{acc}}, F_{\text{err}}, F_{\text{rec}}, F_{\text{diff}}, F_{\text{time}}$), `RecoveryProgressionPolicy` (3 acertos consecutivos + score $\ge 3.0$), `UC-21`..`UC-28`, Handler pós-commit e Repositório `derived_weak_points`. | Planos 01, 02, 03, 04 |
| **Onda 2** | **Plano 06** | `2026-10-29-plan-06-bc04-study-materials-and-local-rag.md` | `BC-04` Domínio (`M-01`..`M-10`), `StudyMaterial`, `DocumentChunk`, `RAGReference`, `IndexingJob`, `UC-29`..`UC-36`, adaptadores Rust de extração textual e ONNX local (`all-MiniLM-L6-v2` INT8), busca híbrida FTS5 + RRF sobre `study_materials`, `derived_rag_chunks` e `derived_rag_chunks_fts`. | Planos 01, 02, 03 |
| **Onda 2** | **Plano 07** | `2026-10-29-plan-07-bc05-ai-orchestration-and-skills.md` | `BC-05` Domínio (`AI-01`..`AI-12`), `OrchestratorAgent`, 5 `SpecialistAgent`s, `AntiSpoilerPolicy` (`AI-03`), `StagedOperation` (`AI-05`), `ToolExecutionGuard` (5 tools fechadas), `SkillValidatorService`, `GeminiApiAdapter`, `UC-37`..`UC-46`, tabelas `skills` e `ai_conversations`. | Planos 01, 02, 03, 04, 05, 06 |
| **Onda 2** | **Plano 08** | `2026-10-29-plan-08-bc06-lifecycle-import-export-backup.md` | `BC-06` Domínio (`L-01`..`L-11`), `TrashEntry` com deleção/restauração em cascata via `TrashBatchId`, `QuestionDuplicateDetector` (SHA-256 + Jaccard trigramas $\ge 0.85$), parsers (`json`, `csv`, `txt`, `anki`), `BackupSnapshot` ZIP/Zstd com `pre_restore`, `UC-47`..`UC-54`. | Planos 01, 02, 03, 04 |
| **Onda 2** | **Plano 09** | `2026-10-29-plan-09-bc07-multi-device-sync.md` | `BC-07` Domínio (`Y-01`..`Y-12`), `SyncEngineService` (3-Way Merge em rascunhos, LWW com HLC, sufixo determinístico `_copy_n`, Set-Union em tombstones), `GoogleDriveSyncAdapter` (OAuth 2.0 PKCE + `appDataFolder` + E2EE), `UC-55`..`UC-62`, tabelas `sync_tombstones` e `sync_conflicts`. | Planos 01, 02 |
| **Onda 3** | **Plano 10** | `2026-10-29-plan-10-ui-ux-design-system-and-app-shell.md` | Tokens CSS Tailwind v4 (`Light`, `Dark`, `High-Contrast AAA`), escala tipográfica elástica (`85%`–`150%`) e densidade, primitivos acessíveis Radix UI, `AppShell` responsivo (Sidebar Desktop / BottomNav Android $\ge 48\text{dp}$) e `ActiveAttemptBanner` (`RF-127`). | Plano 01 |
| **Onda 4** | **Plano 11** | `2026-10-29-plan-11-ui-core-study-flows.md` | Stores Zustand e Telas completas de `BC-01` (Árvore Temática DAG e Editor/Banco de Questões), `BC-02` (Configurador, Runner de Simulado Focado com atalhos de teclado e Revisão/Comparação) e `BC-03` (Dashboard Analítico Data-Dense e Pontos Fracos com Recharts + tabelas acessíveis). | Planos 03, 04, 05, 10 |
| **Onda 4** | **Plano 12** | `2026-10-29-plan-12-ui-supporting-flows-and-composition-root.md` | Stores Zustand e Telas de `BC-04` (Biblioteca RAG e Visualizador com citações), `BC-05` (Chat IA Anti-Spoiler, Painel de Staging `draft` e Skills), `BC-06` (Lixeira, Importação Dedup e Backups), `BC-07` (Sync e Resolução de Conflitos Side-by-Side), `BC-08` (Configurações/Segurança) + `CompositionRoot` E2E. | Planos 06, 07, 08, 09, 10, 11 |

---

## 7. Estratégia de Verificação e Testes (TDD)

1. **Testes Unitários de Domínio (`cd app && pnpm test`):**
   * Cobrem 100% dos 91 invariantes formais (`K-01`..`Y-12`) sem I/O.
2. **Testes Unitários de Casos de Uso (`cd app && pnpm test`):**
   * Cobrem os 62 Casos de Uso (`UC-01`..`UC-62`) com `InMemoryUnitOfWork` e `InProcessEventBus`, verificando *commit*, *rollback* e não emissão de eventos em caso de erro.
3. **Testes Nativos e de Persistência SQLite (`cd app/src-tauri && cargo test`):**
   * Validam a migração `V001__initial_schema.sql` (17 tabelas), pragmas WAL/`foreign_keys`/`trusted_schema`, busca virtual `FTS5`, `TransactionToken` e redação de segredos.
4. **Testes de Interface e Acessibilidade (`cd app && pnpm test`):**
   * Validam stores Zustand, navegação por teclado no Runner de Simulados, `ActiveAttemptBanner`, temas de contraste e tabelas acessíveis de gráficos.

