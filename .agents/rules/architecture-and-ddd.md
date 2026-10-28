# Regras de Arquitetura Hexagonal, DDD e Invariantes do StudyApp

Este documento estabelece as diretrizes arquiteturais obrigatórias, fronteiras de camadas e regras de preservação de invariantes de domínio que **todos os agentes de IA e engenheiros de software** devem obedecer ao desenvolver ou modificar código no repositório **StudyApp**.

---

## 1. Visão Geral e Paradigma Arquitetural

* **Missão do Sistema:** Plataforma de alto desempenho para estudos direcionados e simulados auditáveis, operando sob o paradigma **Local-First / Offline-First**.
* **Arquitetura Base:** Arquitetura Hexagonal (*Ports and Adapters*) orientada a Domain-Driven Design (DDD) Tático.
* **Separacão Rígida de Responsabilidades:** O software divide-se em quatro camadas bem delimitadas:
  1. `app/src/domain/`: Domínio Puro (Zero Frameworks, Core Business Logic).
  2. `app/src/application/`: Casos de Uso, Serviços de Aplicação, Orquestração e UnitOfWork.
  3. `app/src/infrastructure/`: Adaptadores de Persistência (SQLite / rusqlite), Sincronização (Google Drive), Keyring OS e IPC Tauri.
  4. `app/src/presentation/`: Interface do Usuário (React, Tailwind CSS, Zustand Stores desacopladas).

```
   ┌─────────────────────────────────────────────────────────────┐
   │             Presentation (React + Zustand Stores)           │
   └──────────────────────────────┬──────────────────────────────┘
                                  │ invoca
                                  ▼
   ┌─────────────────────────────────────────────────────────────┐
   │          Application (Use Cases + Application Services)     │
   │           - Orquestra transação atômica via UnitOfWork      │
   │           - Despacha Domain Events pós-commit               │
   └───────────────┬─────────────────────────────┬───────────────┘
                   │ usa                         │ implementa
                   ▼                             ▼
   ┌──────────────────────────────┐ ┌────────────────────────────┐
   │         Domain Layer         │ │    Infrastructure Layer    │
   │  - Agregados & Entidades     │ │  - SQLite Repositories     │
   │  - Value Objects imutáveis   │ │  - Tauri 2 Rust Commands   │
   │  - Domain Events & Schemas   │ │  - OS Keyring / Drive Sync │
   │  - Portas (Interfaces)      │ │  - Adapters externos       │
   └──────────────────────────────┘ └────────────────────────────┘
```

---

## 2. Regras Estritas da Camada de Domínio (`app/src/domain/`)

A camada de domínio é o coração do sistema e deve permanecer **100% pura**:

1. **Zero Frameworks e Zero I/O:**
   * **PROIBIDO IMPORTAR:** `tauri`, `@tauri-apps/api`, `react`, `react-dom`, `zustand`, `sqlite`, `rusqlite`, `fs`, `path`, `axios`, `fetch`, SDK do Google Gemini ou qualquer biblioteca dependente de rede, disco ou SO.
   * **Permitido:** TypeScript estrito, utilitários puros de data/cálculo sem dependências de I/O, schemas Zod para validação estrutural de invariantes.

2. **Elementos Permitidos no Domínio:**
   * **Agregados e Entidades:** Raízes de agregação que encapsulam estado e protegem seus invariantes internos.
   * **Value Objects:** Objetos de valor imutáveis com igualdade estrutural (ex: `HLC`, `QuestionContent`, `SelectionCriteria`).
   * **Domain Events:** Fatos ocorridos no domínio representados como tipos imutáveis (`AttemptCompletedEvent`, `QuestionAnsweredEvent`).
   * **Domain Exceptions:** Erros específicos de violação de regra de negócio (`InvariantViolationException`, `DraftNotStagedException`).
   * **Portas (Interfaces):** Definições abstratas de repositórios e serviços de domínio (`IQuestionRepository`, `ISimulationRepository`, `IUnitOfWork`).

3. **Validação de Invariantes em Mutações:**
   * Toda entidade ou agregado deve validar ativamente seus invariantes antes de transicionar de estado.
   * Nenhuma entidade deve poder existir em estado inválido na memória.

---

## 3. Camada de Aplicação (`app/src/application/`) e Transações

1. **Controle Transacional Atômico via `UnitOfWork`:**
   * Todas as operações de escrita que afetam estado persistente devem ser executadas dentro de uma fronteira de transação gerenciada pela porta `UnitOfWork`.
   * A transação utiliza semântica atômica (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`).

2. **Despacho Seguro de Eventos de Domínio (`InProcessEventBus`):**
   * Durante a execução do caso de uso, agregados acumulam eventos internamente (`aggregate.addDomainEvent(evt)`).
   * O despachante de eventos DEVE publicar os eventos acumulados no `InProcessEventBus` **exclusivamente após** a confirmação bem-sucedida do `UnitOfWork.commit()`.
   * Em caso de falha ou rollback, **nenhum evento de domínio pós-persistência pode ser despachado**.

3. **DTOs e Isolamento:**
   * Casos de uso recebem DTOs validados ou comandos primitivos e retornam DTOs de resultado, impedindo vazamento de entidades internas diretamente para componentes visuais.

---

## 4. Preservação dos 91 Invariantes de Domínio

O sistema define **91 invariantes formais** distribuídos nos 8 Bounded Contexts. Qualquer alteração de código deve respeitar e testar os invariantes aplicáveis:

| Bounded Context | Código | Prefixos | Quantidade | Foco dos Invariantes |
|---|---|---|---|---|
| **Conhecimento e Questões** | `BC-01` | `K-01..K-07`, `Q-01..Q-11` | 18 | Árvore temática DAG sem ciclos, disciplinas/assuntos, enunciados, alternativas únicas, gabarito obrigatório |
| **Simulados e Tentativas** | `BC-02` | `S-01..S-06`, `A-01..A-12` | 18 | Critérios de seleção válidos, congelamento de snapshots, imutabilidade de tentativas concluídas, auditoria de revisões |
| **Desempenho e Pontos Fracos** | `BC-03` | `P-01..P-10` | 10 | Diagnóstico determinístico, pesos de fatores, evolução temporal, geração de simulado de recuperação |
| **Materiais e RAG Local** | `BC-04` | `M-01..M-10` | 10 | Integridade de arquivos, chunks indexados com hash, embeddings determinísticos, limpeza de resíduos |
| **Orquestração de IA e Skills**| `BC-05` | `AI-01..AI-12` | 12 | Anti-spoiler durante prova ativa, staging obrigatório para mutações, isolamento de prompts, rate-limits |
| **Ciclo de Vida e Backup** | `BC-06` | `L-01..L-11` | 11 | Lixeira atômica (`TrashBatchId`), integridade de restauração em cascata, backup compactado ZIP verificável |
| **Sincronização Multi-Device** | `BC-07` | `Y-01..Y-12` | 12 | Ordenação causal por HLC, tratamento de conflitos LWW / 3-Way Merge, idempotência de tombstones |
| **Configurações e Segurança** | `BC-08` | Transversais | - | Armazenamento de segredos no OS Keyring, mascaramento em logs, integridade de temas e acessibilidade |

---

## 5. Imutabilidade de Histórico de Simulados e Snapshots

1. **QuestionSnapshot Congelado (`RF-29`, `D-05`, `DS-02`, `RN-01`):**
   * No momento em que uma tentativa de simulado (`Attempt`) é gerada ou iniciada, cada questão é persistida em `attempt_responses` como um `QuestionSnapshot` estruturado e imutável.
   * Modificações posteriores no enunciado, nas alternativas ou no gabarito da questão em `BC-01` **NUNCA alteram silenciosamente o histórico** ou o resultado de simulados concluídos.

2. **Auditoria de Revisões Manuais (`RF-27`, `RN-03`, `RN-04`):**
   * Qualquer reclassificação, anulação ou correção de resposta pós-finalização do simulado DEVE gerar um registro append-only na tabela `answer_revisions`.
   * A nota anterior, a nova nota, a justificativa e o carimbo de data/hora são preservados para fins de auditoria completa.

---

## 6. Segregação de Dados: Primários vs. Derivados Locais

O modelo de dados SQLite é estritamente segregado conforme o Guardrail 3:

1. **14 Tabelas Primárias Sincronizáveis:**
   * Entidades mestre do sistema (`disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`, `simulations`, `attempts`, `attempt_responses`, `answer_revisions`, `study_materials`, `skills`, `ai_conversations`, `sync_tombstones`, `sync_conflicts`).
   * Possuem rastreamento causal completo (`sync_revision`, `sync_base_revision`, `sync_content_hash`, `updated_at`, `lifecycle_status`).
   * Participam dos pacotes de sincronização do Google Drive e do backup ZIP.

2. **3 Tabelas Derivadas Locais (`RN-21`):**
   * Tabelas: `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`.
   * São **100% reconstruíveis localmente** a partir do histórico primário de `attempts` e `study_materials`.
   * **PROIBIÇÃO:** Nunca geram tombstones de deleção, nunca são exportadas em pacotes de sincronização com o Google Drive e nunca bloqueiam backups. Se inconsistentes, devem ser descartadas e recalculadas.

---

## 7. Isolamento de Infraestrutura e Comunicação Tauri 2

1. **Pragmas Obrigatórios do SQLite:**
   Qualquer conexão ao banco de dados SQLite deve aplicar imediatamente os 5 pragmas fundamentais:
   ```sql
   PRAGMA journal_mode = WAL;          -- Alta concorrência sem bloqueio de leituras
   PRAGMA synchronous = NORMAL;        -- Integridade em modo WAL com escrita eficiente
   PRAGMA foreign_keys = ON;           -- Integridade referencial ativa
   PRAGMA busy_timeout = 5000;         -- Tolerância a concorrência (5s)
   PRAGMA trusted_schema = OFF;        -- Defesa em profundidade contra ataques DDL
   ```

2. **IPC Tipado Tauri 2:**
   * O frontend comunica-se com o backend Rust exclusivamente através de comandos Tauri tipados via contratos Zod/Serde.
   * Erros de comandos devem retornar variantes estruturadas (`Result<T, AppError>`), nunca panics em Rust ou rejeições genéricas em TypeScript.

3. **Cofre de Segredos Nativo (`RN-07`, `SEC-01`):**
   * Chaves de API do Google Gemini e tokens de autenticação OAuth residem exclusivamente no Keyring do SO acessado pela crate Rust `keyring`.
   * É terminantemente proibido persistir credenciais em texto claro no SQLite, em `localStorage` ou em arquivos de configurações sincronizáveis.

---

## 8. Guardrails de Inteligência Artificial e Anti-Spoiler

1. **AntiSpoilerPolicy (`AI-03`):**
   * Durante simulados com status `IN_PROGRESS`, qualquer interação com o subsistema de IA proíbe terminantemente a injeção ou devolução de gabaritos comentados, alternativas corretas ou resolução de itens ativos.
   * A IA pode elucidar dúvidas conceituais genéricas, mas não deve responder à questão ativa do simulado para o usuário.

2. **StagedOperation para Mutações de IA (`AI-05`):**
   * Toda geração de artefato por IA (novas questões, resumos estruturados, modificações na árvore de conhecimento) deve ser criada com status temporário `draft` / `staged`.
   * Nenhuma entidade gerada por IA pode ser promovida a definitiva no domínio sem confirmação explícita do usuário.
