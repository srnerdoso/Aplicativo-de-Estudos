# Inventário dos 27 Documentos e Catálogo por Bounded Context

Referência detalhada da skill `studyapp-spec-navigator`.

---

## 1. Inventário dos 27 Documentos de Especificação (`docs/StudyApp/`)

| Diretório | Arquivo | Bounded Contexts | Descrição e Conteúdo Principal |
|---|---|---|---|
| `requirements/` | [SRS.md](../../../../docs/StudyApp/requirements/SRS.md) | Todos (`BC-01` a `BC-08`) | Especificação de Requisitos de Software: 140 RFs, 28 RNs e 12 RNFs. Base contratual de todo o sistema. |
| `decisions/` | [decisoes-organizacao-conhecimento.md](../../../../docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md) | `BC-01` | Decisões formais `D-01` a `D-06`: hierarquia DAG, agregados independentes, rascunhos e snapshots. |
| `decisions/` | [decisoes-simulados-tentativas.md](../../../../docs/StudyApp/decisions/decisoes-simulados-tentativas.md) | `BC-02` | Decisões formais `DS-01` a `DS-06`: desacoplamento Simulation/Attempt, congelamento de snapshot e auditoria. |
| `decisions/` | [decisoes-desempenho-pontos-fracos.md](../../../../docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md) | `BC-03` | Decisões formais `DD-01` a `DD-06`: algoritmo matemático de pontos fracos, pesos e reconstrução analítica. |
| `decisions/` | [decisoes-materiais-rag.md](../../../../docs/StudyApp/decisions/decisoes-materiais-rag.md) | `BC-04` | Decisões formais `DM-01` a `DM-05`: deduplicação SHA-256, chunking, embeddings ONNX e busca híbrida. |
| `decisions/` | [decisoes-ia-agentes-skills.md](../../../../docs/StudyApp/decisions/decisoes-ia-agentes-skills.md) | `BC-05` | Decisões formais `DA-01` a `DA-06`: topologia Hub-and-Spoke, manifesto JSON, Anti-Spoiler e Staging. |
| `decisions/` | [decisoes-ciclo-vida-importacao-backup.md](../../../../docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md) | `BC-06` | Decisões formais `DL-01` a `DL-05`: `TrashBatchId`, retenção de 30 dias, deduplicação de importação e backup ZIP. |
| `decisions/` | [decisoes-sincronizacao.md](../../../../docs/StudyApp/decisions/decisoes-sincronizacao.md) | `BC-07` | Decisões formais `DY-01` a `DY-06`: HLC, tombstones, 3-way merge, convenção `_copy_n` e escopo Google Drive. |
| `modeling/domain/` | [context-map.md](../../../../docs/StudyApp/modeling/domain/context-map.md) | Todos (`BC-01` a `BC-08`) | Mapa de contextos DDD, relacionamentos Upstream/Downstream, papéis (Core, Supporting, Generic) e ACLs. |
| `modeling/domain/` | [modelo-conceitual.md](../../../../docs/StudyApp/modeling/domain/modelo-conceitual.md) | Visão Geral | Glossário de termos ubíquos, mapeamento conceitual preliminar e regras estruturantes. |
| `modeling/domain/` | [modelo-dominio-questoes.md](../../../../docs/StudyApp/modeling/domain/modelo-dominio-questoes.md) | `BC-01` | Modelo tático de Conhecimento e Questões: agregados, VOs, eventos e invariantes `K-01..K-07`, `Q-01..Q-11`. |
| `modeling/domain/` | [modelo-dominio-simulados.md](../../../../docs/StudyApp/modeling/domain/modelo-dominio-simulados.md) | `BC-02` | Modelo tático de Simulados e Tentativas: `Simulation`, `Attempt`, `QuestionSnapshot`, invariantes `S-01..S-06`, `A-01..A-12`. |
| `modeling/domain/` | [modelo-dominio-desempenho.md](../../../../docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md) | `BC-03` | Modelo tático de Desempenho e Pontos Fracos: `WeakPoint`, `RecoveryTracker`, invariantes `P-01..P-10`. |
| `modeling/domain/` | [modelo-dominio-materiais-rag.md](../../../../docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md) | `BC-04` | Modelo tático de RAG Local: `StudyMaterial`, `MaterialVersion`, `DocumentChunk`, invariantes `M-01..M-10`. |
| `modeling/domain/` | [modelo-ciclo-vida-importacao-backup.md](../../../../docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md) | `BC-06` | Modelo tático de Ciclo de Vida: Lixeira unificada, sessões de importação e backup, invariantes `L-01..L-11`. |
| `modeling/usecases/` | [organizacao-conhecimento.md](../../../../docs/StudyApp/modeling/usecases/organizacao-conhecimento.md) | `BC-01` | Casos de Uso `UC-01` a `UC-10`: CRUD de disciplinas, assuntos, subassuntos, questões, rascunhos e tags. |
| `modeling/usecases/` | [simulados-tentativas.md](../../../../docs/StudyApp/modeling/usecases/simulados-tentativas.md) | `BC-02` | Casos de Uso `UC-11` a `UC-20`: criação de simulados, execução, pausa, finalização e revisão de gabarito. |
| `modeling/usecases/` | [desempenho-pontos-fracos.md](../../../../docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md) | `BC-03` | Casos de Uso `UC-21` a `UC-28`: cálculo de métricas, detecção de lacunas, simulados de recuperação e projeções. |
| `modeling/usecases/` | [materiais-rag.md](../../../../docs/StudyApp/modeling/usecases/materiais-rag.md) | `BC-04` | Casos de Uso `UC-29` a `UC-36`: upload de material, chunking, reindexação local e busca semântica híbrida. |
| `modeling/usecases/` | [ia-agentes-skills.md](../../../../docs/StudyApp/modeling/usecases/ia-agentes-skills.md) | `BC-05` | Casos de Uso `UC-37` a `UC-46`: orquestração multiagente, execução de skills, chat contextual e anti-spoiler. |
| `modeling/usecases/` | [ciclo-vida-importacao-backup.md](../../../../docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md) | `BC-06` | Casos de Uso `UC-47` a `UC-54`: envio e restauração da lixeira, expurgo, importação CSV/JSON e backup ZIP. |
| `modeling/usecases/` | [sincronizacao.md](../../../../docs/StudyApp/modeling/usecases/sincronizacao.md) | `BC-07` | Casos de Uso `UC-55` a `UC-62`: autenticação Google PKCE, push/pull incremental, merge 3-way e resolução. |
| `architecture/` | [arquitetura-sistema.md](../../../../docs/StudyApp/architecture/arquitetura-sistema.md) | Geral / `BC-08` | Visão arquitetural em camadas (Hexagonal + Tauri 2), IPC bridge, ciclo de vida e UnitOfWork. |
| `architecture/` | [persistencia-sqlite.md](../../../../docs/StudyApp/architecture/persistencia-sqlite.md) | Persistência | DDL completa das 17 tabelas (14 primárias + 3 derivadas), índices, triggers, pragmas WAL e migrações. |
| `architecture/` | [arquitetura-ia-skills.md](../../../../docs/StudyApp/architecture/arquitetura-ia-skills.md) | `BC-05` | Arquitetura técnica da IA: Hub-and-Spoke, isolamento de ferramentas, orçamentação de tokens e streaming. |
| `architecture/` | [arquitetura-sincronizacao.md](../../../../docs/StudyApp/architecture/arquitetura-sincronizacao.md) | `BC-07` | Arquitetura técnica de Sync: algoritmo HLC, detecção causal, empacotamento E2EE e integração Drive API. |
| `architecture/` | [seguranca-observabilidade-ui.md](../../../../docs/StudyApp/architecture/seguranca-observabilidade-ui.md) | Segurança / UI | Cofre nativo OS (keyring), sanitização de logs, telemetria local, design tokens e acessibilidade WCAG. |

---

## 2. Catálogo Detalhado por Bounded Context (`BC-01` a `BC-08`)

### `BC-01`: Conhecimento e Questões (Core Domain)
* **Diretório:** `app/src/domain/knowledge/` e `app/src/domain/question/`
* **Agregados e Entidades:** `Discipline`, `Subject`, `Subtopic`, `Question`, `QuestionContent`, `ThematicClassification`, `Alternative`
* **Decisões:** `D-01` (Hierarquia), `D-02` (Fronteiras), `D-03` (Rejeição de Rascunho), `D-04` (Classificação Múltipla), `D-05` (Edição Pós-Uso), `D-06` (Exclusão Segura)
* **Casos de Uso:** `UC-01` a `UC-10`
* **Invariantes:** `K-01..K-07` (nome não vazio, unicidade por escopo pai, ciclo em DAG proibido) e `Q-01..Q-11` (enunciado não vazio, gabarito válido, rascunho IA isolado, status de ciclo de vida)

### `BC-02`: Simulados e Tentativas (Core Domain)
* **Diretório:** `app/src/domain/simulation/`
* **Agregados e Entidades:** `Simulation`, `SelectionCriteria`, `Attempt`, `QuestionResponse`, `AnswerRevision`, `QuestionSnapshot`
* **Decisões:** `DS-01` (Desacoplamento Simulation/Attempt), `DS-02` (QuestionSnapshot), `DS-03` (Estrutura de Resposta), `DS-04` (Correção Imediata vs Final), `DS-05` (Semântica de Critérios), `DS-06` (Exclusão em Cascata)
* **Casos de Uso:** `UC-11` a `UC-20`
* **Invariantes:** `S-01..S-06` (título e questões mínimas, apenas questões ativas/aprovadas, deleção com `TrashBatchId`) e `A-01..A-12` (id independente, snapshot imutável, tentativa pausada não aceita respostas, auditoria em `revisions`)

### `BC-03`: Desempenho e Pontos Fracos (Core Domain)
* **Diretório:** `app/src/domain/analytics/`
* **Agregados e Entidades:** `WeakPoint`, `RecoveryTracker`, `WeakPointFactorWeights`, `PerformanceSummary`, `EvolutionSeries`
* **Decisões:** `DD-01` (Escala de Dificuldade), `DD-02` (Classificação Temática), `DD-03` (Fórmula de Pontos Fracos), `DD-04` (Níveis de Severidade), `DD-05` (Recuperação Ponderada), `DD-06` (Reconstrução Derivada)
* **Casos de Uso:** `UC-21` a `UC-28`
* **Invariantes:** `P-01..P-10` (pontuação entre 0.0 e 1.0, pesos normalizados em 1.0, transição determinística de recuperação, dados 100% deriváveis de `attempts`)

### `BC-04`: Materiais de Estudo e RAG Local (Supporting Domain)
* **Diretório:** `app/src/domain/rag/`
* **Agregados e Entidades:** `StudyMaterial`, `MaterialVersion`, `RAGIndex`, `DocumentChunk`, `RAGReference`, `IndexingJob`
* **Decisões:** `DM-01` (Deduplicação e Hash), `DM-02` (Versionamento), `DM-03` (Chunking e Metadados), `DM-04` (Embeddings Locais ONNX), `DM-05` (Ciclo de Vida de Indexação)
* **Casos de Uso:** `UC-29` a `UC-36`
* **Invariantes:** `M-01..M-10` (hash SHA-256 obrigatório, chunks com overlap determinístico, FTS5 e vetores 100% reconstruíveis localmente)

### `BC-05`: Orquestração de IA e Skills (Supporting Domain)
* **Diretório:** `app/src/domain/ai/`
* **Agregados e Entidades:** `OrchestratorAgent`, `SpecialistAgent`, `Skill`, `SkillManifest`, `Conversation`, `ContextBundle`
* **Decisões:** `DA-01` (Hub-and-Spoke), `DA-02` (Manifesto JSON), `DA-03` (Catálogo Fechado de Ferramentas), `DA-04` (Ciclo de Vida de Skills), `DA-05` (Orçamento de Tokens), `DA-06` (Abstração AIProvider e BYOK)
* **Casos de Uso:** `UC-37` a `UC-46`
* **Invariantes:** `AI-01..AI-12` (`AI-03` AntiSpoilerPolicy, `AI-05` StagedOperation, `AI-07` isolamento/validação de ferramentas)

### `BC-06`: Ciclo de Vida, Importação e Backup (Supporting Domain)
* **Diretório:** `app/src/domain/lifecycle/`
* **Agregados e Entidades:** `TrashEntry`, `TrashBatchId`, `ImportSession`, `DuplicateCandidate`, `BackupSnapshot`
* **Decisões:** `DL-01` (Lixeira Unificada), `DL-02` (Deduplicação de Importação), `DL-03` (Formatos JSON/CSV), `DL-04` (Exportação e Restauração Segura), `DL-05` (Backup ZIP e Pré-Restauração)
* **Casos de Uso:** `UC-47` a `UC-54`
* **Invariantes:** `L-01..L-11` (retenção 30 dias, restauração atômica por `TrashBatchId`, validação de integridade de backup ZIP)

### `BC-07`: Sincronização Multi-Dispositivo (Supporting Domain)
* **Diretório:** `app/src/domain/sync/`
* **Agregados e Entidades:** `SyncSession`, `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `MergeResolution`
* **Decisões:** `DY-01` (Relógio HLC e Versões), `DY-02` (Tombstones Persistentes), `DY-03` (Detecção Causal), `DY-04` (Mesclagem e Sufixo `_copy_n`), `DY-05` (Escopo Estrito de Tabelas), `DY-06` (Identidade Google Única)
* **Casos de Uso:** `UC-55` a `UC-62`
* **Invariantes:** `Y-01..Y-12` (monotonicidade HLC, tombstones prevalecem sobre mutações passadas, derivados locais nunca sincronizam)

### `BC-08`: Configurações, Segurança e UI (Generic Domain)
* **Diretório:** `app/src/domain/settings/` e `app/src/domain/security/`
* **Agregados e Entidades:** `SyncedSettings`, `LocalDeviceSettings`, `SecurityPolicy`, `CredentialVaultRef`, `GoogleIdentity`
* **Papel:** Configurações globais/locais, cofre OS Keyring, temas, acessibilidade WCAG e observabilidade.
