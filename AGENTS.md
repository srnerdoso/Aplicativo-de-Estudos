# AGENTS.md — Protocolo Operacional, Arquitetura e Guardrails do StudyApp

Este documento estabelece as diretrizes obrigatórias de arquitetura, protocolo operacional, invariantes de domínio e mapeamento de especificações para **Agentes de IA e Engenheiros de Software** atuando no repositório **StudyApp**.

---

## 1. Identidade e Missão do Sistema

* **Nome do Produto:** StudyApp
* **Missão:** Plataforma de alta performance para estudos direcionados, resolução de questões e simulados auditáveis, construída sob os paradigmas **Local-First** e **Offline-First**. O sistema assegura soberania completa do usuário sobre seus dados, navegação instantânea sem latência de rede, diagnóstico determinístico e explicável de lacunas de aprendizagem (pontos fracos), e assistência pedagógica de IA contextualizada e estritamente protegida contra *spoilers* de gabarito.
* **Paradigma Arquitetural:** Arquitetura Hexagonal (Ports and Adapters) orientada a Domain-Driven Design (DDD) Tático.
* **Stack Tecnológica:**
  * **Core Nativo & Desktop Runtime:** Tauri 2 (Rust) — gerencia ciclo de vida, janelas, I/O nativo, cofre de chaves do SO (*Keyring/Keychain*), ONNX Runtime local para embeddings vetoriais e persistência SQLite.
  * **Frontend & Interface:** React (v18/19), TypeScript (Strict Mode), Zustand (gerenciamento de estado de apresentação desacoplado do domínio), Tailwind CSS, Zod (validação de borda e schemas IPC).
  * **Persistência Relacional:** SQLite local via rusqlite/SQLCipher (`PRAGMA journal_mode = WAL`, `foreign_keys = ON`, `trusted_schema = OFF`), busca textual via módulo virtual FTS5.
  * **Sincronização Nuvem (Opcional):** Google Drive (`appDataFolder`) via OAuth 2.0 PKCE, ordenação causal por Relógio Lógico Híbrido (HLC), resolução de conflitos determinística (3-Way Merge / LWW) e criptografia E2EE sem intermediários em nuvens de terceiros.
  * **Inteligência Artificial:** Google Gemini API (modelo `BYOK` — *Bring Your Own Key*) com chaves mantidas exclusivamente no Keystore nativo do sistema operacional.

---

## 2. Protocolo Operacional para Agentes de IA

Qualquer agente de IA atuando neste repositório DEVE seguir estritamente este protocolo de 5 passos antes e durante qualquer alteração:

1. **Consulta Obrigatória às Especificações (Spec-First):**
   * NUNCA adivinhe regras de negócio, nomes de campos, tipos ou contratos de transação.
   * Consulte a [Tabela de Roteamento de Especificações](#5-tabela-de-roteamento-tarefa--especificação) e leia os documentos relevantes em `docs/StudyApp/` antes de propor planos ou código.
   * Mantenha rastreabilidade explícita com os 62 Casos de Uso (`UC-01`..`UC-62`) e as 40 Decisões Formais (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`).

2. **Preservação Rígida dos 91 Invariantes de Domínio:**
   * O sistema possui 91 invariantes formais codificados nos modelos de domínio (`K-01`..`K-08`, `Q-01`..`Q-12`, `S-01`..`S-07`, `A-01`..`A-09`, `P-01`..`P-10`, `M-01`..`M-10`, `AI-01`..`AI-10`, `L-01`..`L-08`, `Y-01`..`Y-09`, `SEC-01`..`SEC-08`).
   * Toda mutação em entidades ou agregados DEVE validar seus respectivos invariantes antes de persistir alterações. Violação de invariante constitui bug crítico de regressão.

3. **Ciclo TDD e Verificação Baseada em Evidências:**
   * Escreva testes unitários de domínio e casos de uso ANTES da implementação de produção.
   * Testes de domínio rodam de forma pura e ultrarrápida, sem emuladores, banco em disco ou runtime Tauri.
   * Antes de declarar qualquer tarefa concluída, execute os comandos de verificação (`test`, `lint`, scripts de auditoria) e confirme a saída real. Nunca emita declarações de sucesso sem evidências empíricas.

4. **Uso de Skills Locais Especializadas (`.agents/skills/`):**
   * Ative e utilize as skills do repositório conforme a necessidade:
     * `studyapp-spec-navigator`: Para busca e exploração detalhada dos 27 documentos de especificação.
     * `studyapp-domain-builder`: Para guiar o scaffolding e a implementação de agregados, portas e use cases em TDD.
     * `studyapp-docs-auditor`: Para auditar integridade de wikilinks, tabelas Markdown e contagem de itens formais.

5. **Regras de Documentação e Markdown:**
   * Em arquivos Markdown com tabelas, todo pipe dentro de links Obsidian (`[[...]]`) DEVE ser escapado com barra invertida (`[[Arquivo#Seção\|Rótulo]]`).
   * Nunca renomeie ou reutilize IDs formais existentes (`D-xx`, `UC-xx`, prefixos de invariantes).

---

## 3. Guardrails Arquiteturais Inegociáveis (Hard Gates)

Estes 5 guardrails constituem barreiras estritas de compilação, code review e validação estática:

```mermaid
flowchart TD
    subgraph UI["Camada de Apresentação (React + Zustand)"]
        Components["Componentes React"]
        Stores["Zustand Stores"]
    end

    subgraph App["Camada de Aplicação (Use Cases)"]
        UC["Application Services / Use Cases"]
        UoW["UnitOfWork Port"]
        EventBus["InProcessEventBus"]
    end

    subgraph Domain["Camada de Domínio Puro (Zero Frameworks)"]
        Aggregates["Agregados & Entidades"]
        VOs["Value Objects"]
        Events["Domain Events"]
        Ports["Portas de Repositório & Serviços"]
    end

    subgraph Infra["Camada de Infraestrutura"]
        SQLiteRepo["SQLite Repositories (rusqlite)"]
        TauriCmd["Tauri IPC Commands (Rust)"]
        ExternalAdapters["Google Drive & Gemini Adapters"]
    end

    Components --> Stores
    Stores --> UC
    UC --> Domain
    UC --> UoW
    UoW -.->|Implementa| SQLiteRepo
    SQLiteRepo -.->|Implementa| Ports
    TauriCmd --> UC
    UoW -->|Commit bem-sucedido| EventBus
```

### Guardrail 1: Pureza Absoluta da Camada de Domínio (`app/src/domain/`)
* O diretório `app/src/domain/` contém exclusivamente TypeScript puro (e crates Rust de domínio, quando aplicável).
* **PROIBIDO IMPORTAR:** `tauri`, `@tauri-apps/api`, `react`, `react-dom`, `zustand`, `sqlite`, `rusqlite`, `fetch`, `axios`, SDK do Google Gemini, bibliotecas de UI ou utilitários com I/O de disco.
* O domínio define apenas: Agregados, Entidades, Value Objects imutáveis, Eventos de Domínio, Exceções de Domínio e Portas (interfaces) abstratas de repositórios e serviços.
* Serialização, mapeamento de tabelas SQLite e conversão de DTOs pertencem às camadas de Aplicação ou Infraestrutura.

### Guardrail 2: Controle Transacional Explícito via `UnitOfWork`
* Cada execução de caso de uso de escrita que modifica estado DEVE ocorrer sob uma fronteira transacional atômica gerenciada pela porta `UnitOfWork` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`).
* Os Agregados acumulam eventos de domínio internamente durante a execução (`aggregate.addDomainEvent(...)`).
* O `ApplicationService` dispara os eventos acumulados no `InProcessEventBus` **exclusivamente após** a conclusão bem-sucedida do `UnitOfWork.commit()`. Se houver `rollback()`, nenhum evento de domínio pós-persistência é despachado.

### Guardrail 3: Segregação Estrita entre Estado Primário e Estado Derivado Local
* O banco de dados SQLite é dividido em dois grupos estritamente separados:
  1. **14 Tabelas Primárias Sincronizáveis:** Possuem rastreamento causal (`sync_revision`, `sync_base_revision`, `sync_content_hash`, `updated_at`, `lifecycle_status`). São os dados mestres do usuário que participam da sincronização e do backup.
  2. **3 Tabelas Derivadas Locais (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`):** Armazenam índices, projeções analíticas e vetores de busca. Conforme a regra `RN-21`, dados derivados são **100% reconstruíveis localmente** a partir do histórico primário (`attempts` e `study_materials`).
* **Regra de Isolamento:** Tabelas derivadas NUNCA geram tombstones, NUNCA trafegam em pacotes de sincronização do Google Drive e NUNCA bloqueiam backups. Se corrompidas ou apagadas, o sistema as recria em segundo plano.

### Guardrail 4: Imutabilidade de Histórico de Simulados e Snapshots
* Ao iniciar ou criar uma tentativa de simulado (`Attempt`), cada questão é congelada na tabela `attempt_responses` como um `QuestionSnapshot` estruturado e imutável (`RF-29`, `D-05`, `DS-02`, `RN-01`).
* Modificações futuras no enunciado ou gabarito da questão original em `BC-01` NUNCA alteram silenciosamente o resultado de simulados passados.
* Qualquer revisão ou correção manual pós-finalização de simulado deve gerar um registro imutável em `answer_revisions` (`RF-27`, `RN-03`, `RN-04`), preservando a trilha de auditoria completa da nota anterior e da nova nota.

### Guardrail 5: Segurança, Proteção Anti-Spoiler e Staging de IA
* **AntiSpoilerPolicy (`AI-03`):** Durante simulados em andamento, o módulo de orquestração de IA proíbe estritamente a injeção ou devolução de gabaritos comentados, alternativas corretas ou pistas diretas. A IA pode responder dúvidas conceituais, mas nunca resolver a questão ativa do simulado para o aluno.
* **StagedOperation (`AI-05`):** Toda ação de mutação estrutural gerada por IA (rascunhos de questões geradas, reestruturação da árvore temática, sugestões de plano de estudo) deve ser salva no estado temporário de *staging* (`draft`), exigindo confirmação explícita do usuário antes de se tornar permanente no domínio.
* **Segurança de Credenciais (`RN-07`, `SEC-01`):** Chaves de API do Google Gemini e tokens de autenticação residem exclusivamente no Keystore/Keychain do sistema operacional acessado via comandos Rust seguros (crate `keyring`). É terminantemente proibido gravar credenciais em tabelas SQLite em texto claro, em `SyncedSettings` ou em logs de observabilidade.

---

## 4. Matriz Mestra dos 8 Bounded Contexts (`BC-01` a `BC-08`)

| ID | Bounded Context | Diretório Domínio | Papel DDD | Agregados Raiz & Entidades | Decisões | Casos de Uso | Invariantes | Especificações Principais |
|---|---|---|---|---|---|---|---|---|
| `BC-01` | **Conhecimento e Questões** | `knowledge/`<br/>`question/` | Core | `Discipline`, `Subject`, `Subtopic`, `Question`, `QuestionContent`, `ThematicClassification` | `D-01` a `D-07` (7) | `UC-01` a `UC-10` (10) | `K-01`..`K-08` (8)<br/>`Q-01`..`Q-12` (12) | `modeling/domain/modelo-dominio-questoes.md`<br/>`decisions/decisoes-organizacao-conhecimento.md`<br/>`specifications/especificacao-questoes.md` |
| `BC-02` | **Simulados e Tentativas** | `simulation/` | Core | `Simulation`, `SelectionCriteria`, `Attempt`, `QuestionResponse`, `AnswerRevision`, `QuestionSnapshot` | `DS-01` a `DS-07` (7) | `UC-11` a `UC-20` (10) | `S-01`..`S-07` (7)<br/>`A-01`..`A-09` (9) | `modeling/domain/modelo-dominio-simulados.md`<br/>`decisions/decisoes-simulados-tentativas.md`<br/>`specifications/especificacao-simulados.md` |
| `BC-03` | **Desempenho e Pontos Fracos** | `analytics/` | Core | `WeakPoint`, `RecoveryTracker`, `WeakPointFactorWeights`, `PerformanceSummary`, `EvolutionSeries` | `DD-01` a `DD-05` (5) | `UC-21` a `UC-28` (8) | `P-01`..`P-10` (10) | `modeling/domain/modelo-dominio-desempenho.md`<br/>`decisions/decisoes-desempenho-pontos-fracos.md`<br/>`specifications/especificacao-desempenho.md` |
| `BC-04` | **Materiais de Estudo e RAG Local** | `rag/` | Supporting | `StudyMaterial`, `MaterialVersion`, `RAGIndex`, `DocumentChunk`, `RAGReference`, `IndexingJob` | `DM-01` a `DM-06` (6) | `UC-29` a `UC-38` (10) | `M-01`..`M-10` (10) | `modeling/domain/modelo-dominio-materiais-rag.md`<br/>`decisions/decisoes-materiais-estudo-rag.md`<br/>`specifications/especificacao-materiais-rag.md` |
| `BC-05` | **Orquestração de IA e Skills** | `ai/` | Supporting | `OrchestratorAgent`, `SpecialistAgent`, `Skill`, `SkillManifest`, `Conversation`, `ContextBundle` | `DA-01` a `DA-06` (6) | `UC-39` a `UC-46` (8) | `AI-01`..`AI-10` (10) | `modeling/domain/modelo-dominio-orquestracao-ia.md`<br/>`decisions/decisoes-orquestracao-ia-skills.md`<br/>`specifications/especificacao-orquestracao-ia.md` |
| `BC-06` | **Ciclo de Vida, Importação e Backup** | `lifecycle/` | Supporting | `TrashEntry`, `TrashBatchId`, `ImportSession`, `DuplicateCandidate`, `BackupSnapshot` | `DL-01` a `DL-04` (4) | `UC-47` a `UC-54` (8) | `L-01`..`L-08` (8) | `modeling/domain/modelo-dominio-ciclo-vida-backup.md`<br/>`decisions/decisoes-ciclo-vida-backup.md`<br/>`specifications/especificacao-ciclo-vida-backup.md` |
| `BC-07` | **Sincronização Multi-Dispositivo** | `sync/` | Supporting | `SyncSession`, `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `MergeResolution` | `DY-01` a `DY-05` (5) | `UC-55` a `UC-62` (8) | `Y-01`..`Y-09` (9) | `modeling/domain/modelo-dominio-sincronizacao.md`<br/>`decisions/decisoes-sincronizacao-nuvem.md`<br/>`specifications/especificacao-sincronizacao.md` |
| `BC-08` | **Configurações, Segurança e UI** | `settings/`<br/>`security/` | Generic | `SyncedSettings`, `LocalDeviceSettings`, `SecurityPolicy`, `CredentialVaultRef`, `GoogleIdentity` | Transversais | Suporte a todos os UCs | `SEC-01`..`SEC-08` (8) | `architecture/arquitetura-sistema.md`<br/>`architecture/persistencia-sqlite.md`<br/>`architecture/seguranca-observabilidade-ui.md` |

**Totais Consolidados:** 8 Bounded Contexts • 40 Decisões Formais • 62 Casos de Uso • 91 Invariantes de Domínio e Segurança.

---

## 5. Tabela de Roteamento Tarefa -> Especificação

Quando você receber uma instrução ou tarefa de código, use esta tabela para localizar instantaneamente os arquivos de especificação obrigatórios antes de iniciar o planejamento:

| Se a sua tarefa envolve... | Você DEVE ler estes arquivos em `docs/StudyApp/` |
|---|---|
| **Árvore de Conhecimento, Disciplinas, Assuntos, Pré-requisitos ou Grafo DAG** | `modeling/domain/modelo-dominio-questoes.md` (seções 4 e 5)<br/>`decisions/decisoes-organizacao-conhecimento.md` (`D-01`, `D-02`, `D-06`, `D-07`)<br/>`specifications/especificacao-questoes.md` (`UC-01` a `UC-05`) |
| **Banco de Questões, Formulação de Enunciados, Gabaritos, Rascunhos ou Classificação** | `modeling/domain/modelo-dominio-questoes.md` (seções 6 e 7)<br/>`decisions/decisoes-organizacao-conhecimento.md` (`D-03`, `D-04`, `D-05`)<br/>`specifications/especificacao-questoes.md` (`UC-06` a `UC-10`) |
| **Configuração de Simulados, Critérios Dinâmicos, Execução de Provas, Pausa ou Snapshots** | `modeling/domain/modelo-dominio-simulados.md`<br/>`decisions/decisoes-simulados-tentativas.md` (`DS-01` a `DS-07`)<br/>`specifications/especificacao-simulados.md` (`UC-11` a `UC-20`) |
| **Cálculo de Desempenho, Detecção de Pontos Fracos ou Simulado de Recuperação** | `modeling/domain/modelo-dominio-desempenho.md`<br/>`decisions/decisoes-desempenho-pontos-fracos.md` (`DD-01` a `DD-05`)<br/>`specifications/especificacao-desempenho.md` (`UC-21` a `UC-28`) |
| **Upload de Materiais (PDF/MD/EPUB), Chunking, Embeddings Locais ou RAG Híbrido** | `modeling/domain/modelo-dominio-materiais-rag.md`<br/>`decisions/decisoes-materiais-estudo-rag.md` (`DM-01` a `DM-06`)<br/>`specifications/especificacao-materiais-rag.md` (`UC-29` a `UC-38`) |
| **Agentes de IA, Chamadas Gemini, Prompts Anti-Spoiler, Staging de IA ou Skills** | `modeling/domain/modelo-dominio-orquestracao-ia.md`<br/>`decisions/decisoes-orquestracao-ia-skills.md` (`DA-01` a `DA-06`)<br/>`specifications/especificacao-orquestracao-ia.md` (`UC-39` a `UC-46`) |
| **Lixeira, Deleção em Cascata (`TrashBatchId`), Backup Local (ZIP) ou Importação (JSON/CSV)** | `modeling/domain/modelo-dominio-ciclo-vida-backup.md`<br/>`decisions/decisoes-ciclo-vida-backup.md` (`DL-01` a `DL-04`)<br/>`specifications/especificacao-ciclo-vida-backup.md` (`UC-47` a `UC-54`) |
| **Sincronização Nuvem (Google Drive), HLC, Conflitos de Edição ou Tombstones** | `modeling/domain/modelo-dominio-sincronizacao.md`<br/>`decisions/decisoes-sincronizacao-nuvem.md` (`DY-01` a `DY-05`)<br/>`specifications/especificacao-sincronizacao.md` (`UC-55` a `UC-62`) |
| **Schema DDL SQLite, Migrações, Índices, Configuração WAL ou `UnitOfWork`** | `architecture/persistencia-sqlite.md`<br/>`architecture/arquitetura-sistema.md` |
| **Cofre de Senhas OS (Keyring), Mascaramento de Logs, Telemetria ou Segurança** | `architecture/seguranca-observabilidade-ui.md` |
| **Arquitetura de Testes Unitários, Mocks, Testes de Integração ou Fixtures** | `architecture/estrategia-testes.md` |
| **Componentes de UI, Tokens Visuais, Temas Claro/Escuro ou Acessibilidade WCAG** | `architecture/design-system-tokens.md` |

---

## 6. Síntese da Persistência SQLite e Sincronização

### 6.1 Pragmas Obrigatórios de Inicialização

Toda conexão SQLite inicializada no backend Rust DEVE aplicar os seguintes pragmas:

```sql
PRAGMA journal_mode = WAL;          -- Concorrência leitura/escrita e jobs em segundo plano
PRAGMA synchronous = NORMAL;        -- Integridade transacional segura com alta performance em WAL
PRAGMA foreign_keys = ON;           -- Integridade referencial relacional estrita
PRAGMA busy_timeout = 5000;         -- 5 segundos de espera antes de retornar SQLITE_BUSY
PRAGMA trusted_schema = OFF;        -- Defesa em profundidade contra ataques via schemas dinâmicos
```

### 6.2 As 17 Tabelas do Schema Local

O banco de dados SQLite é composto por exatamente 14 tabelas primárias sincronizáveis e 3 tabelas locais derivadas:

| Tabela | BC | Categoria | Chave Primária | Rastreamento Causal & Sync | Estratégia de Merge |
|---|---|---|---|---|---|
| `disciplines` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW + sufixo `_copy_n` em colisão de nomes |
| `subjects` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW + sufixo `_copy_n` em colisão de nomes |
| `subtopics` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW + sufixo `_copy_n` em colisão de nomes |
| `questions` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Merge em rascunhos / LWW em metadados |
| `question_classifications` | `BC-01` | Primária | `(question_id, node_kind, node_id)` | Vinculada ao ciclo da questão | Set-Union (União de classificações) |
| `simulations` | `BC-02` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW |
| `attempts` | `BC-02` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | Append-Only (imutável) / LWW em status |
| `attempt_responses` | `BC-02` | Primária | `(attempt_id, question_id)` | Vinculada à tentativa | Append-Only (QuestionSnapshot imutável) |
| `answer_revisions` | `BC-02` | Primária | `id TEXT` | `amended_at` | Append-Only (trilha de auditoria histórica) |
| `study_materials` | `BC-04` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW em metadados / Versionamento de arquivo |
| `skills` | `BC-05` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | LWW + versionamento de manifesto |
| `ai_conversations` | `BC-05` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | Append-Only em mensagens / LWW em título |
| `sync_tombstones` | `BC-07` | Primária | `(entity_type, entity_id)` | `deleted_at, deleted_by_device_id` | Set-Union (Tombstone prevalece sobre mutação anterior) |
| `sync_conflicts` | `BC-07` | Primária | `id TEXT` | `detected_at` | Local-Only / Append-Only (resolução manual) |
| `derived_weak_points` | `BC-03` | Derivada | `id TEXT` | Nenhuma (nunca sincroniza) | Reconstruível via projeção analítica de `attempts` |
| `derived_rag_chunks` | `BC-04` | Derivada | `id TEXT` | Nenhuma (nunca sincroniza) | Reconstruível via reindexação de `study_materials` |
| `derived_rag_chunks_fts` | `BC-04` | Derivada (FTS5) | `chunk_id` | Nenhuma (nunca sincroniza) | Reconstruível via tabela virtual FTS5 |

---

## 7. Referência Rápida de Comandos e Ambiente

```powershell
# Executar testes unitários do frontend e domínio
cd app && pnpm test

# Executar testes do backend Rust (Tauri)
cd app/src-tauri && cargo test

# Verificar auditoria completa de documentação e links
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```
