# Registro de Decisões: Sincronização Multi-Dispositivo e Resolução de Conflitos (BC-07)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 10 (`RF-93` a `RF-108`), seção 16 (`RN-15`, `RN-16`, `RN-21`, `RN-26` a `RN-28`), seção 21 e seção 27 ("representação de versões", "tombstones para exclusões sincronizadas", "representação de conflitos", "algoritmo de mesclagem", "convenção `_copy_n`", "mecanismo de sincronização incremental", "resolução de concorrência") do [[SRS]].

---

### DY-01 — Representação de versões e sincronização incremental

**Contexto:** a seção 27 do [[SRS]] exige definir a representação de versões, o mecanismo de sincronização incremental e a resolução de concorrência entre dispositivos.

**Decisão:**
- Cada item sincronizável possui um envelope de metadados `SyncItemDescriptor`:
  - `entityType: SyncEntityType` e `entityId: string`;
  - `revision: HlcTimestamp` (string HLC `TEXT` `<14-digit-wallMs>-<4-hex-counter>-<deviceId>`, lexicograficamente comparável);
  - `baseRevision: HlcTimestamp` (última revisão HLC confirmada em comum com o estado remoto);
  - `contentHash: string` (SHA-256 canônico do payload serializado);
  - `lastModifiedByDeviceId: string` e `updatedAt: Timestamp`.
- O estado remoto no `SyncProvider` mantém um arquivo de manifesto leve `sync-manifest.json` (listando `(entityType, entityId, revision, contentHash, updatedAt)` e os `Tombstone`s ativos) mais objetos/arquivos endereçados por conteúdo (`blobs/<contentHash>`).
- Na sincronização incremental, o cliente baixa apenas `sync-manifest.json`, compara com os `SyncItemDescriptor` locais e transfere exclusivamente os itens cujo `contentHash` mudou desde o último cursor sincronizado (`lastSyncCursor`).

---

### DY-02 — Tombstones para exclusões permanentes e lixeira sincronizada (RN-15 e RF-106)

**Contexto:** [[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RF-106 — Lixeira sincronizada|RF-106]] e [[SRS#RN-15 — Exclusões sincronizadas|RN-15]] exigem que mudanças na lixeira (envio à lixeira e restauração) e exclusões permanentes sejam propagadas entre dispositivos, impedindo que um item excluído permanentemente reapareça durante a sincronização.

**Decisão:**
- **Lixeira sincronizada (`RF-106`):** como `LifecycleState` (`Active` | `Trashed { trashedAt, batchId }`) faz parte do próprio agregado, mover para a lixeira ou restaurar incrementa `revision` e sincroniza normalmente como atualização de estado da entidade.
- **Exclusão permanente (`RN-15`):** quando um item é excluído permanentemente da lixeira (`UC-48`), o registro da entidade é apagado e substituído por um `Tombstone { entityType, entityId, lastRevision: HlcTimestamp, deletedAt, deletedByDeviceId }`.
- **Limpeza física de materiais e GC de blobs (`DM-01`):** ao aplicar ou purgar um `Tombstone` de `study_materials`, o arquivo físico local só é removido se nenhuma outra linha ativa de `study_materials` referenciar o mesmo `content_sha256`. No provedor remoto, o Garbage Collector (GC) remove `blobs/<contentHash>` órfãos que não constem no `sync-manifest.json` ativo.
- Quando um dispositivo encontra um `Tombstone` remoto:
  - Se a versão local tinha `revision <= tombstone.lastRevision` (não foi modificada concorrentemente após a exclusão), o item local é removido silenciosamente.
  - Se a versão local foi editada ou restaurada concorrentemente em outro dispositivo (`local.revision > tombstone.lastRevision` com `baseRevision` anterior), registra-se um `SyncConflict` do tipo `edit_vs_delete` (`EditVsDelete`) para decisão explícita do usuário ([[SRS#RN-16 — Conflitos|RN-16]]).

---

### DY-03 — Detecção de concorrência e isolamento de conflitos pendentes (RN-16 e RF-104)

**Contexto:** [[SRS#RF-98 — Conflitos|RF-98]], [[SRS#RF-99 — Visualização de diferenças|RF-99]], [[SRS#RF-104 — Conflitos pendentes|RF-104]] e [[SRS#RN-16 — Conflitos|RN-16]] determinam que conflitos sejam detectados, que o usuário visualize as diferenças, que nenhuma versão seja descartada automaticamente e que conflitos pendentes preservem ambas as versões sem impedir a sincronização dos demais dados.

**Decisão:**
- A detecção usa comparação de **três vias baseada na revisão ancestral (`baseRevision`)**:
  - Se apenas o lado local mudou (`remote.contentHash == baseHash`): *Fast-forward Push* (envia versão local).
  - Se apenas o lado remoto mudou (`local.contentHash == baseHash`): *Fast-forward Pull* (aplica versão remota).
  - Se ambos mudaram mas produziram o mesmo `contentHash`: convergente, atualiza `baseRevision` sem conflito.
  - Se ambos mudaram com `contentHash` distintos: cria-se uma entidade `SyncConflict` armazenando integralmente `localPayload`, `remotePayload` e `basePayload` (quando disponível), mantendo o item em estado `ConflictPending`.
- Itens sem conflito na mesma sessão de sincronização são enviados e baixados normalmente ([[SRS#RF-104 — Conflitos pendentes|RF-104]]).

---

### DY-04 — Algoritmo de mesclagem e convenção de renomeação _copy_n (RF-102 e RF-103)

**Contexto:** [[SRS#RF-100 — Resolução em lote|RF-100]] a [[SRS#RF-103 — Cópias incrementadas|RF-103]] exigem resolução individual e em lote (`ReplaceAllWithLocal`, `ReplaceAllWithRemote`, `MergeAll`) e determinam que, quando a mesclagem produzir entidades que não possam coexistir com o mesmo nome, o sistema gere nomes incrementados como `_copy_1`, `_copy_2`.

**Decisão:**
- O serviço `ConflictMergePolicy` executa a mesclagem determinística por tipo de entidade:
  1. **Questões (`Question`):** mescla campos independentes alterados em relação à base (ex.: tags são unidas por conjunto `local.tags ∪ remote.tags`; classificação temática une nós sem violar `Q-07`). Se ambos os lados alteraram de forma incompatível o `QuestionContent` (enunciado/opções/gabarito), a ação `Merge` preserva a questão local e insere a variante remota como uma nova questão com novo `QuestionId`.
  2. **Nós de Conhecimento (`Discipline`, `Subject`, `Subtopic`), Simulados (`Simulation`) e `Skill`s:** quando a mesclagem (ou criação concorrente de dois irmãos com o mesmo nome, violando `K-04`) exige manter ambos os registros ou quando um conflito de nome ocorre entre irmãos ativos, o gerador `IncrementedCopyNameGenerator` aplica o sufixo `_copy_n`:
     - Dado o nome base `baseName` (removendo eventual sufixo `_copy_\d+` já existente) e o conjunto de nomes irmãos ativos `existingNames` (comparação case-insensitive), escolhe o menor inteiro $n \ge 1$ tal que `"${baseName}_copy_${n}"` não pertença a `existingNames` (ex.: `Direito Constitucional_copy_1`, `Direito Constitucional_copy_2` — [[SRS#RF-103 — Cópias incrementadas|RF-103]]).
  3. **Tentativas (`Attempt`):** como cada tentativa é independente (`RN-01`), se uma mesma tentativa sofreu alterações pós-finalização (`AnswerRevision`) em dois dispositivos, a mesclagem une cronologicamente as listas `revisions` por questão, adota a revisão de maior `amendedAt` como resposta corrente e recalcula o `AttemptResult`.

---

### DY-05 — Escopo estrito de dados sincronizados vs excluídos da sincronização

**Contexto:** [[SRS#RF-93 — Dados sincronizados|RF-93]] lista os 9 grupos de dados sincronizados, enquanto [[SRS#RN-07 — Credenciais|RN-07]], [[SRS#RN-21 — Dados derivados|RN-21]], [[SRS#RN-22 — Backup|RN-22]] e [[SRS#RN-26 — Configurações locais|RN-26]] proíbem ou dispensam a sincronização de outros artefatos.

**Decisão:**
- **Sincronizados (`RF-93`):** (1) questões; (2) disciplinas; (3) assuntos e subassuntos; (4) simulados; (5) tentativas; (6) histórico de conversas de IA; (7) arquivos e metadados de materiais/PDFs; (8) Skills (com reaprovação local obrigatória para skills não-builtin: `status = 'inactive'`, `enabled = 0`, `approved_permissions_json = NULL` no dispositivo receptor per `RF-65`, `RF-67` e `AI-04`); (9) configurações funcionais sincronizáveis (`SyncedSettings`: `activeAiProviderId`, `globalAiModelId`, `defaultCorrectionTiming`, `weakPointConfig`, `trashRetentionDays`, `autoSyncEnabled`, `ragAutoIndexEnabled`, `notificationsEnabled`, `dailyTargetMinutes`, `dailyQuestionGoal` — excluindo `autoBackupFrequency` per `RN-22`).
- **Nunca sincronizados:** `sync_conflicts` (Local-Only Operacional), `GoogleAccountBinding`, `deviceId`, `lastSyncCursor`, credenciais de IA e tokens OAuth (`RN-07`, `RF-123`, `SEC-01`); configurações locais de dispositivo (`LocalDeviceSettings`, como zoom, tamanho de fonte, responsividade e intervalo de backup local `RN-26`, `RF-119`, `RN-22`); tabelas derivadas (`derived_weak_points`, `derived_recovery_trackers`, `derived_rag_chunks`, `derived_rag_chunks_fts` — `RN-21`, reconstruídos localmente); snapshots de backup local (`RN-22`).

---

### DY-06 — Identidade Google única e desconexão sem perda de dados locais (RN-27, RN-28 e RF-108)

**Contexto:** [[SRS#RF-107 — Conta Google única|RF-107]], [[SRS#RF-108 — Desconexão Google|RF-108]], [[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-27 — Google|RN-27]] e [[SRS#RN-28 — Conta única|RN-28]] definem que cada instalação usa uma única conta Google como identidade lógica e para o `GoogleDriveSyncProvider`, e que ao desconectar a conta os dados locais permanecem disponíveis.

**Decisão:**
- O vínculo com a conta Google (`GoogleAccountBinding { sub, email, displayName, connectedAt }`) é único por instalação (`RN-28`).
- Executar `disconnectGoogleAccount()`:
  1. Revoga e remove os tokens OAuth do `SecureStoragePort` local;
  2. Pausa o agendador de sincronização automática;
  3. **Preserva 100% do banco SQLite, materiais, questões, tentativas e configurações locais**, mantendo o aplicativo plenamente funcional em modo offline (`RF-108`, `RF-145`).
