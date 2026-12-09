# Matrizes Formais: Decisões, Invariantes e Schema SQLite

Referência consolidada da skill `studyapp-spec-navigator`.

---

## 1. Matriz de Decisões Formais (40 Decisões)

| BC | Prefixo | Faixa | Qtd | Tópicos Centrais | Documento de Referência (`docs/StudyApp/`) |
|---|---|---|---|---|---|
| `BC-01` | `D-` | `D-01` a `D-06` | 6 | Hierarquia Conhecimento, Agregados Independentes, Rascunhos IA, Snapshot em Edição | `decisions/decisoes-organizacao-conhecimento.md` |
| `BC-02` | `DS-` | `DS-01` a `DS-06` | 6 | Desacoplamento Simulation/Attempt, QuestionSnapshot, Auditoria de Resposta, Cascata Lixeira | `decisions/decisoes-simulados-tentativas.md` |
| `BC-03` | `DD-` | `DD-01` a `DD-06` | 6 | Escala Dificuldade, Algoritmo de Pontos Fracos, Recuperação Ponderada, Reconstrução Analítica | `decisions/decisoes-desempenho-pontos-fracos.md` |
| `BC-04` | `DM-` | `DM-01` a `DM-05` | 5 | Deduplicação SHA-256, Versionamento de Material, Chunking Híbrido, Embeddings Locais ONNX | `decisions/decisoes-materiais-rag.md` |
| `BC-05` | `DA-` | `DA-01` a `DA-06` | 6 | Hub-and-Spoke Orquestrador, Manifesto JSON de Skill, Anti-Spoiler, Staged Operations, BYOK | `decisions/decisoes-ia-agentes-skills.md` |
| `BC-06` | `DL-` | `DL-01` a `DL-05` | 5 | Lixeira Unificada, TrashBatchId, Deduplicação de Importação, Backup ZIP com Metadados | `decisions/decisoes-ciclo-vida-importacao-backup.md` |
| `BC-07` | `DY-` | `DY-01` a `DY-06` | 6 | Relógio HLC, Tombstones, Resolução 3-Way Merge, Convenção `_copy_n`, Escopo de Tabelas | `decisions/decisoes-sincronizacao.md` |

---

## 2. Matriz de Invariantes de Domínio (91 Invariantes)

| Domínio / Agregado | BC | Prefixo | Qtd | Faixa | Documento Onde Está Especificado (`docs/StudyApp/`) |
|---|---|---|---|---|---|
| Árvore de Conhecimento | `BC-01` | `K-` | 7 | `K-01` a `K-07` | `modeling/domain/modelo-dominio-questoes.md` (seção 4.3) |
| Questões e Conteúdo | `BC-01` | `Q-` | 11 | `Q-01` a `Q-11` | `modeling/domain/modelo-dominio-questoes.md` (seção 6.3) |
| Configuração de Simulados | `BC-02` | `S-` | 6 | `S-01` a `S-06` | `modeling/domain/modelo-dominio-simulados.md` (seção 3.2) |
| Tentativas e Snapshots | `BC-02` | `A-` | 12 | `A-01` a `A-12` | `modeling/domain/modelo-dominio-simulados.md` (seção 4.4) |
| Desempenho e Pontos Fracos | `BC-03` | `P-` | 10 | `P-01` a `P-10` | `modeling/domain/modelo-dominio-desempenho.md` (seção 3.3) |
| Materiais de Estudo e RAG | `BC-04` | `M-` | 10 | `M-01` a `M-10` | `modeling/domain/modelo-dominio-materiais-rag.md` (seção 3.3) |
| Orquestração de IA e Skills | `BC-05` | `AI-` | 12 | `AI-01` a `AI-12` | `architecture/arquitetura-ia-skills.md` (seção 6) |
| Ciclo de Vida e Lixeira | `BC-06` | `L-` | 11 | `L-01` a `L-11` | `modeling/domain/modelo-ciclo-vida-importacao-backup.md` (seção 3.3) |
| Sincronização e HLC | `BC-07` | `Y-` | 12 | `Y-01` a `Y-12` | `architecture/arquitetura-sincronizacao.md` (seção 6) |
| **Total Consolidado** | - | - | **91** | - | - |

---

## 3. As 17 Tabelas do Schema SQLite (14 Primárias + 3 Derivadas)

| Tabela | BC | Categoria | Chave Primária | Rastreamento Causal & Sync | Estratégia de Merge |
|---|---|---|---|---|---|
| `disciplines` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04, `_copy_n`) |
| `subjects` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04, `_copy_n`) |
| `subtopics` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04, `_copy_n`) |
| `questions` | `BC-01` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04) |
| `question_classifications` | `BC-01` | Primária | `(question_id, node_kind, node_id)` | Vinculada ao ciclo da questão | Set-Union (União de classificações) |
| `simulations` | `BC-02` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04, `_copy_n`) |
| `attempts` | `BC-02` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | Append-Only em `revisions` (DY-04) / 3-Way Conflict Detection (Y-04 / RN-16) |
| `attempt_responses` | `BC-02` | Primária | `(attempt_id, question_id)` | Vinculada à tentativa | Append-Only (QuestionSnapshot imutável) |
| `answer_revisions` | `BC-02` | Primária | `id TEXT` | `amended_at` | Append-Only (trilha de auditoria histórica) |
| `study_materials` | `BC-04` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Versionamento de arquivo |
| `skills` | `BC-05` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Reaprovação local (AI-04) |
| `ai_conversations` | `BC-05` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico |
| `sync_tombstones` | `BC-07` | Primária | `(entity_type, entity_id)` | `last_revision, deleted_at, deleted_by_device_id` | Set-Union (Tombstone prevalece se `local <= last_revision`; senão `EditVsDelete`) |
| `synced_settings` | `BC-08` | Primária | `id TEXT` | `sync_revision, sync_base_revision, sync_content_hash, updated_at` | 3-Way Conflict Detection (Y-04 / RN-16) |
| `sync_conflicts` | `BC-07` | Local-Only Operacional | `id TEXT` | `detected_at` | Local-Only / Nunca sincronizada (resolução manual) |
| `derived_weak_points` | `BC-03` | Derivada | `id TEXT` | Nenhuma (nunca sincroniza) | Reconstruível via projeção analítica de `attempts` |
| `derived_recovery_trackers` | `BC-03` | Derivada | `id TEXT` | Nenhuma (nunca sincroniza) | Reconstruível via projeção analítica de `attempts` |
| `derived_rag_chunks` | `BC-04` | Derivada | `id TEXT` | Nenhuma (nunca sincroniza) | Reconstruível via reindexação de `study_materials` |
| `derived_rag_chunks_fts` | `BC-04` | Derivada (FTS5) | `chunk_id` | Nenhuma (nunca sincroniza) | Reconstruível via tabela virtual FTS5 |
