---
name: studyapp-spec-navigator
description: Guides agents and developers through navigating, searching, and cross-referencing the 27 specification and DDD modeling documents of StudyApp across bounded contexts BC-01 to BC-08, decisions D-01..DY-06, use cases UC-01..UC-62, and invariants K-01..Y-12. Use when planning features, researching requirements, verifying domain rules, or locating architecture contracts.
---

# StudyApp Specification Navigator

Este guia fornece um catálogo indexado, runbook de navegação e matriz de rastreabilidade para os **27 documentos formais de especificação e modelagem DDD** do StudyApp localizados em `docs/StudyApp/`.

> [!IMPORTANT]
> **Regra de Ouro (Spec-First):** Nunca adivinhe contratos de dados, regras de negócio, nomes de campos SQLite ou fluxos de caso de uso. Consulte sempre os documentos originais indicados neste guia antes de planejar ou implementar qualquer funcionalidade.

---

## 1. Inventário dos 27 Documentos de Especificação

Os 27 documentos estão organizados em 4 subdiretórios principais:

| Diretório | Arquivo | Bounded Contexts | Descrição e Conteúdo Principal |
|---|---|---|---|
| `requirements/` | [SRS.md](../../../docs/StudyApp/requirements/SRS.md) | Todos (`BC-01` a `BC-08`) | Especificação de Requisitos de Software: 140 RFs, 28 RNs e 12 RNFs. Base contratual de todo o sistema. |
| `decisions/` | [decisoes-organizacao-conhecimento.md](../../../docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md) | `BC-01` | Decisões formais `D-01` a `D-06`: hierarquia DAG, agregados independentes, rascunhos e snapshots. |
| `decisions/` | [decisoes-simulados-tentativas.md](../../../docs/StudyApp/decisions/decisoes-simulados-tentativas.md) | `BC-02` | Decisões formais `DS-01` a `DS-06`: desacoplamento Simulation/Attempt, congelamento de snapshot e auditoria. |
| `decisions/` | [decisoes-desempenho-pontos-fracos.md](../../../docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md) | `BC-03` | Decisões formais `DD-01` a `DD-06`: algoritmo matemático de pontos fracos, pesos e reconstrução analítica. |
| `decisions/` | [decisoes-materiais-rag.md](../../../docs/StudyApp/decisions/decisoes-materiais-rag.md) | `BC-04` | Decisões formais `DM-01` a `DM-05`: deduplicação SHA-256, chunking, embeddings ONNX e busca híbrida. |
| `decisions/` | [decisoes-ia-agentes-skills.md](../../../docs/StudyApp/decisions/decisoes-ia-agentes-skills.md) | `BC-05` | Decisões formais `DA-01` a `DA-06`: topologia Hub-and-Spoke, manifesto JSON, Anti-Spoiler e Staging. |
| `decisions/` | [decisoes-ciclo-vida-importacao-backup.md](../../../docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md) | `BC-06` | Decisões formais `DL-01` a `DL-05`: `TrashBatchId`, retenção de 30 dias, deduplicação de importação e backup ZIP. |
| `decisions/` | [decisoes-sincronizacao.md](../../../docs/StudyApp/decisions/decisoes-sincronizacao.md) | `BC-07` | Decisões formais `DY-01` a `DY-06`: HLC, tombstones, 3-way merge, convenção `_copy_n` e escopo Google Drive. |
| `modeling/domain/` | [context-map.md](../../../docs/StudyApp/modeling/domain/context-map.md) | Todos (`BC-01` a `BC-08`) | Mapa de contextos DDD, relacionamentos Upstream/Downstream, papéis (Core, Supporting, Generic) e ACLs. |
| `modeling/domain/` | [modelo-conceitual.md](../../../docs/StudyApp/modeling/domain/modelo-conceitual.md) | Visão Geral | Glossário de termos ubíquos, mapeamento conceitual preliminar e regras estruturantes. |
| `modeling/domain/` | [modelo-dominio-questoes.md](../../../docs/StudyApp/modeling/domain/modelo-dominio-questoes.md) | `BC-01` | Modelo tático de Conhecimento e Questões: agregados, VOs, eventos e invariantes `K-01..K-07`, `Q-01..Q-11`. |
| `modeling/domain/` | [modelo-dominio-simulados.md](../../../docs/StudyApp/modeling/domain/modelo-dominio-simulados.md) | `BC-02` | Modelo tático de Simulados e Tentativas: `Simulation`, `Attempt`, `QuestionSnapshot`, invariantes `S-01..S-06`, `A-01..A-12`. |
| `modeling/domain/` | [modelo-dominio-desempenho.md](../../../docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md) | `BC-03` | Modelo tático de Desempenho e Pontos Fracos: `WeakPoint`, `RecoveryTracker`, invariantes `P-01..P-10`. |
| `modeling/domain/` | [modelo-dominio-materiais-rag.md](../../../docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md) | `BC-04` | Modelo tático de RAG Local: `StudyMaterial`, `MaterialVersion`, `DocumentChunk`, invariantes `M-01..M-10`. |
| `modeling/domain/` | [modelo-ciclo-vida-importacao-backup.md](../../../docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md) | `BC-06` | Modelo tático de Ciclo de Vida: Lixeira unificada, sessões de importação e backup, invariantes `L-01..L-11`. |
| `modeling/usecases/` | [organizacao-conhecimento.md](../../../docs/StudyApp/modeling/usecases/organizacao-conhecimento.md) | `BC-01` | Casos de Uso `UC-01` a `UC-10`: CRUD de disciplinas, assuntos, subassuntos, questões, rascunhos e tags. |
| `modeling/usecases/` | [simulados-tentativas.md](../../../docs/StudyApp/modeling/usecases/simulados-tentativas.md) | `BC-02` | Casos de Uso `UC-11` a `UC-20`: criação de simulados, execução, pausa, finalização e revisão de gabarito. |
| `modeling/usecases/` | [desempenho-pontos-fracos.md](../../../docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md) | `BC-03` | Casos de Uso `UC-21` a `UC-28`: cálculo de métricas, detecção de lacunas, simulados de recuperação e projeções. |
| `modeling/usecases/` | [materiais-rag.md](../../../docs/StudyApp/modeling/usecases/materiais-rag.md) | `BC-04` | Casos de Uso `UC-29` a `UC-36`: upload de material, chunking, reindexação local e busca semântica híbrida. |
| `modeling/usecases/` | [ia-agentes-skills.md](../../../docs/StudyApp/modeling/usecases/ia-agentes-skills.md) | `BC-05` | Casos de Uso `UC-37` a `UC-46`: orquestração multiagente, execução de skills, chat contextual e anti-spoiler. |
| `modeling/usecases/` | [ciclo-vida-importacao-backup.md](../../../docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md) | `BC-06` | Casos de Uso `UC-47` a `UC-54`: envio e restauração da lixeira, expurgo, importação CSV/JSON e backup ZIP. |
| `modeling/usecases/` | [sincronizacao.md](../../../docs/StudyApp/modeling/usecases/sincronizacao.md) | `BC-07` | Casos de Uso `UC-55` a `UC-62`: autenticação Google PKCE, push/pull incremental, merge 3-way e resolução. |
| `architecture/` | [arquitetura-sistema.md](../../../docs/StudyApp/architecture/arquitetura-sistema.md) | Geral / `BC-08` | Visão arquitetural em camadas (Hexagonal + Tauri 2), IPC bridge, ciclo de vida e UnitOfWork. |
| `architecture/` | [persistencia-sqlite.md](../../../docs/StudyApp/architecture/persistencia-sqlite.md) | Persistência | DDL completa das 17 tabelas (14 primárias + 3 derivadas), índices, triggers, pragmas WAL e migrações. |
| `architecture/` | [arquitetura-ia-skills.md](../../../docs/StudyApp/architecture/arquitetura-ia-skills.md) | `BC-05` | Arquitetura técnica da IA: Hub-and-Spoke, isolamento de ferramentas, orçamentação de tokens e streaming. |
| `architecture/` | [arquitetura-sincronizacao.md](../../../docs/StudyApp/architecture/arquitetura-sincronizacao.md) | `BC-07` | Arquitetura técnica de Sync: algoritmo HLC, detecção causal, empacotamento E2EE e integração Drive API. |
| `architecture/` | [seguranca-observabilidade-ui.md](../../../docs/StudyApp/architecture/seguranca-observabilidade-ui.md) | Segurança / UI | Cofre nativo OS (keyring), sanitização de logs, telemetria local, design tokens e acessibilidade WCAG. |

---

## 2. Catálogo de Roteamento por Bounded Context (`BC-01` a `BC-08`)

### `BC-01`: Conhecimento e Questões (Core Domain)
* **Diretório no código:** `app/src/domain/knowledge/` e `app/src/domain/question/`
* **Agregados e Entidades:** `Discipline`, `Subject`, `Subtopic`, `Question`, `QuestionContent`, `ThematicClassification`, `Alternative`
* **Decisões Formais:** `D-01` (Hierarquia), `D-02` (Fronteiras), `D-03` (Rejeição de Rascunho), `D-04` (Classificação Múltipla), `D-05` (Edição Pós-Uso), `D-06` (Exclusão Segura)
* **Casos de Uso:** `UC-01` a `UC-10`
* **Invariantes:**
  * Hierarquia de Conhecimento: `K-01` a `K-07` (ex.: `K-01` nome não vazio, `K-02` unicidade de nome por escopo pai, `K-07` ciclo em DAG proibido)
  * Banco de Questões: `Q-01` a `Q-11` (ex.: `Q-01` enunciado não vazio, `Q-03` gabarito válido, `Q-06` rascunho IA isolado, `Q-11` status de ciclo de vida)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md`
  * `docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md`
  * `docs/StudyApp/modeling/usecases/organizacao-conhecimento.md`

### `BC-02`: Simulados e Tentativas (Core Domain)
* **Diretório no código:** `app/src/domain/simulation/`
* **Agregados e Entidades:** `Simulation`, `SelectionCriteria`, `Attempt`, `QuestionResponse`, `AnswerRevision`, `QuestionSnapshot`
* **Decisões Formais:** `DS-01` (Desacoplamento Simulation/Attempt), `DS-02` (QuestionSnapshot), `DS-03` (Estrutura de Resposta), `DS-04` (Correção Imediata vs Final), `DS-05` (Semântica de Critérios), `DS-06` (Exclusão em Cascata)
* **Casos de Uso:** `UC-11` a `UC-20`
* **Invariantes:**
  * Simulado: `S-01` a `S-06` (ex.: `S-01` título e questões mínimas, `S-02` apenas questões ativas e aprovadas, `S-06` deleção com `TrashBatchId`)
  * Tentativas: `A-01` a `A-12` (ex.: `A-01` id independente por tentativa, `A-02` snapshot imutável, `A-05` tentativa pausada não aceita respostas, `A-07` auditoria pós-finalização em `revisions`)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md`
  * `docs/StudyApp/decisions/decisoes-simulados-tentativas.md`
  * `docs/StudyApp/modeling/usecases/simulados-tentativas.md`

### `BC-03`: Desempenho e Pontos Fracos (Core Domain)
* **Diretório no código:** `app/src/domain/analytics/`
* **Agregados e Entidades:** `WeakPoint`, `RecoveryTracker`, `WeakPointFactorWeights`, `PerformanceSummary`, `EvolutionSeries`
* **Decisões Formais:** `DD-01` (Escala de Dificuldade), `DD-02` (Classificação Temática), `DD-03` (Fórmula de Pontos Fracos), `DD-04` (Níveis de Severidade), `DD-05` (Recuperação Ponderada), `DD-06` (Reconstrução Derivada)
* **Casos de Uso:** `UC-21` a `UC-28`
* **Invariantes:** `P-01` a `P-10` (ex.: `P-01` pontuação entre 0.0 e 1.0, `P-03` pesos normalizados em 1.0, `P-06` transição determinística de status de recuperação, `P-10` dados 100% deriváveis de `attempts`)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md`
  * `docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md`
  * `docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md`

### `BC-04`: Materiais de Estudo e RAG Local (Supporting Domain)
* **Diretório no código:** `app/src/domain/rag/`
* **Agregados e Entidades:** `StudyMaterial`, `MaterialVersion`, `RAGIndex`, `DocumentChunk`, `RAGReference`, `IndexingJob`
* **Decisões Formais:** `DM-01` (Deduplicação e Hash), `DM-02` (Versionamento), `DM-03` (Chunking e Metadados), `DM-04` (Embeddings Locais ONNX), `DM-05` (Ciclo de Vida de Indexação)
* **Casos de Uso:** `UC-29` a `UC-36`
* **Invariantes:** `M-01` a `M-10` (ex.: `M-01` hash SHA-256 obrigatório, `M-03` chunks indexados com overlap determinístico, `M-07` índice FTS5 e vetores 100% reconstruíveis localmente)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`
  * `docs/StudyApp/decisions/decisoes-materiais-rag.md`
  * `docs/StudyApp/modeling/usecases/materiais-rag.md`

### `BC-05`: Orquestração de IA e Skills (Supporting Domain)
* **Diretório no código:** `app/src/domain/ai/`
* **Agregados e Entidades:** `OrchestratorAgent`, `SpecialistAgent`, `Skill`, `SkillManifest`, `Conversation`, `ContextBundle`
* **Decisões Formais:** `DA-01` (Hub-and-Spoke), `DA-02` (Manifesto JSON), `DA-03` (Catálogo Fechado de Ferramentas), `DA-04` (Ciclo de Vida de Skills), `DA-05` (Orçamento de Tokens), `DA-06` (Abstração AIProvider e BYOK)
* **Casos de Uso:** `UC-37` a `UC-46`
* **Invariantes:** `AI-01` a `AI-12` (ex.: `AI-03` AntiSpoilerPolicy em simulados ativos, `AI-05` StagedOperation para mutações, `AI-07` isolamento e validação de parâmetros de ferramentas)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/architecture/arquitetura-ia-skills.md`
  * `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`
  * `docs/StudyApp/modeling/usecases/ia-agentes-skills.md`

### `BC-06`: Ciclo de Vida, Importação e Backup (Supporting Domain)
* **Diretório no código:** `app/src/domain/lifecycle/`
* **Agregados e Entidades:** `TrashEntry`, `TrashBatchId`, `ImportSession`, `DuplicateCandidate`, `BackupSnapshot`
* **Decisões Formais:** `DL-01` (Lixeira Unificada), `DL-02` (Deduplicação de Importação), `DL-03` (Formatos JSON/CSV), `DL-04` (Exportação e Restauração Segura), `DL-05` (Backup ZIP e Pré-Restauração)
* **Casos de Uso:** `UC-47` a `UC-54`
* **Invariantes:** `L-01` a `L-11` (ex.: `L-01` retenção padrão de 30 dias na lixeira, `L-04` restauração atômica por `TrashBatchId`, `L-07` validação estrita de integridade de backup ZIP antes de restaurar)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md`
  * `docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md`
  * `docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md`

### `BC-07`: Sincronização Multi-Dispositivo (Supporting Domain)
* **Diretório no código:** `app/src/domain/sync/`
* **Agregados e Entidades:** `SyncSession`, `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `MergeResolution`
* **Decisões Formais:** `DY-01` (Relógio HLC e Versões), `DY-02` (Tombstones Persistentes), `DY-03` (Detecção Causal), `DY-04` (Mesclagem e Sufixo `_copy_n`), `DY-05` (Escopo Estrito de Tabelas), `DY-06` (Identidade Google Única)
* **Casos de Uso:** `UC-55` a `UC-62`
* **Invariantes:** `Y-01` a `Y-12` (ex.: `Y-01` monotonicidade estrita do relógio HLC, `Y-03` tombstones prevalecem sobre mutações passadas, `Y-07` dados derivados locais nunca são sincronizados)
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/architecture/arquitetura-sincronizacao.md`
  * `docs/StudyApp/decisions/decisoes-sincronizacao.md`
  * `docs/StudyApp/modeling/usecases/sincronizacao.md`

### `BC-08`: Configurações, Segurança e UI (Generic Domain)
* **Diretório no código:** `app/src/domain/settings/` e `app/src/domain/security/`
* **Agregados e Entidades:** `SyncedSettings`, `LocalDeviceSettings`, `SecurityPolicy`, `CredentialVaultRef`, `GoogleIdentity`
* **Papel:** Configurações globais e locais, gerenciamento seguro de segredos, temas de interface e observabilidade.
* **Arquivos Obrigatórios para Leitura:**
  * `docs/StudyApp/architecture/arquitetura-sistema.md`
  * `docs/StudyApp/architecture/persistencia-sqlite.md`
  * `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`

---

## 3. Matriz de Decisões Formais (40 Decisões)

| BC | Prefixo | Faixa | Tópicos Centrais | Documento de Referência |
|---|---|---|---|---|
| `BC-01` | `D-` | `D-01` a `D-06` | Hierarquia Conhecimento, Agregados Independentes, Rascunhos IA, Snapshot em Edição | `decisions/decisoes-organizacao-conhecimento.md` |
| `BC-02` | `DS-` | `DS-01` a `DS-06` | Desacoplamento Simulation/Attempt, QuestionSnapshot, Auditoria de Resposta, Cascata Lixeira | `decisions/decisoes-simulados-tentativas.md` |
| `BC-03` | `DD-` | `DD-01` a `DD-06` | Escala Dificuldade, Algoritmo de Pontos Fracos, Recuperação Ponderada, Reconstrução Analítica | `decisions/decisoes-desempenho-pontos-fracos.md` |
| `BC-04` | `DM-` | `DM-01` a `DM-05` | Deduplicação SHA-256, Versionamento de Material, Chunking Híbrido, Embeddings Locais ONNX | `decisions/decisoes-materiais-rag.md` |
| `BC-05` | `DA-` | `DA-01` a `DA-06` | Hub-and-Spoke Orquestrador, Manifesto JSON de Skill, Anti-Spoiler, Staged Operations, BYOK | `decisions/decisoes-ia-agentes-skills.md` |
| `BC-06` | `DL-` | `DL-01` a `DL-05` | Lixeira Unificada, TrashBatchId, Deduplicação de Importação, Backup ZIP com Metadados | `decisions/decisoes-ciclo-vida-importacao-backup.md` |
| `BC-07` | `DY-` | `DY-01` a `DY-06` | Relógio HLC, Tombstones, Resolução 3-Way Merge, Convenção `_copy_n`, Escopo de Tabelas | `decisions/decisoes-sincronizacao.md` |

---

## 4. Matriz de Invariantes de Domínio (91 Invariantes)

| Domínio / Agregado | Prefixo | Quantidade | Faixa | Documento Onde Está Especificado |
|---|---|---|---|---|
| Árvore de Conhecimento | `K-` | 7 | `K-01` a `K-07` | `modeling/domain/modelo-dominio-questoes.md` (seção 4.3) |
| Questões e Conteúdo | `Q-` | 11 | `Q-01` a `Q-11` | `modeling/domain/modelo-dominio-questoes.md` (seção 6.3) |
| Configuração de Simulados | `S-` | 6 | `S-01` a `S-06` | `modeling/domain/modelo-dominio-simulados.md` (seção 3.2) |
| Tentativas e Snapshots | `A-` | 12 | `A-01` a `A-12` | `modeling/domain/modelo-dominio-simulados.md` (seção 4.4) |
| Desempenho e Pontos Fracos | `P-` | 10 | `P-01` a `P-10` | `modeling/domain/modelo-dominio-desempenho.md` (seção 3.3) |
| Materiais de Estudo e RAG | `M-` | 10 | `M-01` a `M-10` | `modeling/domain/modelo-dominio-materiais-rag.md` (seção 3.3) |
| Orquestração de IA e Skills | `AI-` | 12 | `AI-01` a `AI-12` | `architecture/arquitetura-ia-skills.md` (seção 6) |
| Ciclo de Vida e Lixeira | `L-` | 11 | `L-01` a `L-11` | `modeling/domain/modelo-ciclo-vida-importacao-backup.md` (seção 3.3) |
| Sincronização e HLC | `Y-` | 12 | `Y-01` a `Y-12` | `architecture/arquitetura-sincronizacao.md` (seção 6) |
| **Total Consolidado** | - | **91** | - | - |

---

## 5. Estratégias e Comandos Rápidos de Busca

Para localizar requisitos ou regras rapidamente no terminal PowerShell:

```powershell
# 1. Localizar menções a um Invariante específico (ex: AI-03)
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bAI-03\b"

# 2. Localizar menções a uma Decisão formal (ex: D-05 ou DS-02)
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bDS-02\b"

# 3. Localizar um Caso de Uso específico (ex: UC-14)
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bUC-14\b"

# 4. Localizar uma Regra de Negócio do SRS (ex: RN-21)
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bRN-21\b"
```
