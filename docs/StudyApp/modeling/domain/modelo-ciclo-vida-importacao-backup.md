# Modelo de Domínio Tático: Ciclo de Vida, Importação/Exportação e Backup (BC-06)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Ciclo de Vida, Importação/Exportação e Backup (`BC-06`)**, implementando os casos de uso de [[ciclo-vida-importacao-backup]] e as decisões de [[decisoes-ciclo-vida-importacao-backup]].

## 2. Diagrama de Classes do Domínio

```mermaid
classDiagram
    class TrashEntry {
        <<Value Object / Read Projection>>
        +TrashItemKind itemKind
        +String itemId
        +String displayTitle
        +TrashBatchId batchId
        +DateTime trashedAt
        +DateTime expiresAt
    }

    class ImportSession {
        <<Aggregate Root>>
        +ImportSessionId id
        +ImportFormat format
        +List~ImportCandidateQuestion~ candidates
        +Map~Int,ImportConflictAction~ resolutions
        +ImportSessionStatus status
        +DateTime createdAt
    }

    class DuplicateMatch {
        <<Value Object>>
        +QuestionId existingQuestionId
        +DuplicateMatchKind matchKind
        +Float similarityScore
    }

    class BackupSnapshot {
        <<Aggregate Root / Local Metadata>>
        +BackupId id
        +BackupTrigger trigger
        +DateTime createdAt
        +DateTime expiresAt
        +String sha256Checksum
        +Int byteSize
        +String archiveUri
    }

    class BackupConfig {
        <<Value Object>>
        +Boolean autoBackupEnabled
        +Int intervalMinutes
        +Int retentionDays
    }

    ImportSession *-- "1..*" ImportCandidateQuestion
    ImportCandidateQuestion *-- "0..*" DuplicateMatch
```

## 3. Invariantes de Ciclo de Vida, Importação e Backup (`L-01` a `L-11`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `L-01` | Nenhuma entidade sincronizável ativa é destruída diretamente pelo usuário; toda exclusão inicial transiciona `LifecycleState` para `Trashed`. | Agregados de domínio + `TrashApplicationService` | [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RN-17 — Lixeira\|RN-17]], [[SRS]] §23 |
| `L-02` | A exclusão permanente só é permitida a partir do estado `Trashed` (manual ou por expiração de retenção) e sempre produz um `Tombstone` para sincronização. | `TrashApplicationService` | [[SRS#RF-139 — Exclusão permanente\|RF-139]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]] |
| `L-03` | Na restauração de um nó da árvore de conhecimento (`K-06`), se um irmão ativo com o mesmo nome (case-insensitive, `K-04`) tiver sido criado enquanto o nó estava na lixeira, a restauração aplica sufixo incrementado `_copy_n` ou exige renomeação. | `KnowledgeHierarchyPolicy` + `TrashApplicationService` | [[SRS#RF-103 — Cópias incrementadas\|RF-103]], [[SRS#RF-140 — Restauração da lixeira\|RF-140]] |
| `L-04` | Toda sessão de importação (`ImportSession`) executa a detecção de duplicidade (`ExactFingerprint` ou similaridade Jaccard de trigramas $\ge 0{,}85$) antes de persistir qualquer questão. | `QuestionDuplicateDetector` | [[SRS#RF-134 — Detecção de duplicidade\|RF-134]], [[decisoes-ciclo-vida-importacao-backup#DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)\|DL-02]] |
| `L-05` | Uma `ImportSession` que possua candidatos com `DuplicateMatch` não pode ser concluída (`Committed`) enquanto houver conflito sem `ImportConflictAction` (`Skip`, `ReplaceExisting` ou `KeepBoth`) definida pelo usuário. | `ImportSession.commit` | [[SRS#RF-135 — Conflitos de importação\|RF-135]], [[decisoes-ciclo-vida-importacao-backup#DL-03 — Resolução de conflitos de importação e formatos suportados (RF-133 e RF-135)\|DL-03]] |
| `L-06` | `ReplaceExisting` na importação atualiza a `Question` existente mantendo seu `QuestionId`; `KeepBoth` cria uma nova `Question` com novo `QuestionId` e `origin.source = 'import'`. | `QuestionImportService` | `R-05`, [[SRS#RF-14 — Origem da questão\|RF-14]], [[SRS#RF-135 — Conflitos de importação\|RF-135]] |
| `L-07` | Em `BackupConfig`, os valores padrão iniciais são `intervalMinutes = 30` e `retentionDays = 2`, com mínimo `intervalMinutes >= 5` e `retentionDays >= 1`. | VO `BackupConfig` | [[SRS#RF-110 — Intervalo\|RF-110]], [[SRS#RF-111 — Retenção\|RF-111]] |
| `L-08` | Todo `BackupSnapshot` representa um snapshot completo e autocontido do estado respaldado no instante `createdAt`, validado por `sha256Checksum`. | `LocalBackupService` | [[SRS#RF-112 — Snapshot\|RF-112]], [[SRS#RN-23 — Backup local\|RN-23]], [[SRS#RN-24 — Backup completo\|RN-24]] |
| `L-09` | Nenhuma operação de restauração (`restoreBackup` ou `restoreExportPackage`) pode iniciar a escrita no banco local sem antes concluir com sucesso a gravação de um `BackupSnapshot` com `trigger = 'pre_restore'`. | `LocalBackupService.restore` | [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-137 — Restauração segura\|RF-137]], [[SRS#RN-25 — Pré-restauração\|RN-25]] |
| `L-10` | Nem `BackupSnapshot` nem pacotes gerados por `ExportSelection` podem conter credenciais de IA ou tokens OAuth. | `LocalBackupService`, `DataExportService` | [[SRS#RF-123 — Credenciais não sincronizadas\|RF-123]], [[SRS#RN-07 — Credenciais\|RN-07]] |
| `L-11` | Backups locais jamais são enviados pelo `SyncProvider`, e operações de sincronização jamais apagam ou substituem `BackupSnapshot`s locais. | Fronteira entre `BC-06` e `BC-07` | [[SRS#RN-22 — Backup\|RN-22]], [[SRS]] §22, §25 (itens 11 e 12) |

## 4. Portas e Serviços

```typescript
interface QuestionImportParserPort {
  readonly supportedFormat: 'json' | 'csv' | 'txt' | 'anki';
  parse(rawInput: Uint8Array | string): Promise<ImportCandidateQuestion[]>;
}

interface QuestionDuplicateDetector {
  computeExactFingerprint(candidate: ImportCandidateQuestion): string;
  findDuplicates(
    candidates: ImportCandidateQuestion[],
    existingQuestions: ExistingQuestionDigest[]
  ): Map<number, DuplicateMatch[]>;
}

interface LocalBackupService {
  createSnapshot(trigger: 'scheduled' | 'manual' | 'pre_restore'): Promise<BackupSnapshot>;
  purgeExpiredSnapshots(now: Timestamp): Promise<BackupId[]>;
  restoreSnapshot(snapshotId: BackupId): Promise<{ preRestoreBackupId: BackupId }>;
}
```

