# Arquitetura e Modelo de Domínio Tático: Sincronização e Conflitos (BC-07)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático e o protocolo arquitetural do Bounded Context **Sincronização Multi-Dispositivo (`BC-07`)**, implementando os casos de uso de [[sincronizacao]] e as decisões de [[decisoes-sincronizacao]].

## 2. Diagrama de Classes de Sincronização

```mermaid
classDiagram
    class SyncItemDescriptor {
        <<Value Object>>
        +SyncEntityType entityType
        +String entityId
        +HlcTimestamp revision
        +HlcTimestamp baseRevision
        +String contentHash
        +String lastModifiedByDeviceId
        +DateTime updatedAt
    }

    class Tombstone {
        <<Value Object>>
        +SyncEntityType entityType
        +String entityId
        +HlcTimestamp lastRevision
        +DateTime deletedAt
        +String deletedByDeviceId
    }

    class SyncConflict {
        <<Local-Only Operational Entity>>
        +ConflictId id
        +SyncEntityType entityType
        +String entityId
        +ConflictKind conflictKind
        +String localContentHash
        +String remoteContentHash
        +Object localPayload
        +Object remotePayload
        +Object basePayload
        +DateTime detectedAt
    }

    class SyncProvider {
        <<Port Interface>>
        +fetchManifest() SyncManifest
        +downloadBlobs(hashes: List~String~) Map~String,Uint8Array~
        +uploadBlobsAndManifest(blobs: Map~String,Uint8Array~, manifest: SyncManifest, expectedManifestEtag: String) void
    }

    class GoogleDriveSyncProvider {
        <<Infrastructure Adapter>>
    }

    class LocalFolderSyncProvider {
        <<Infrastructure Adapter>>
    }

    GoogleDriveSyncProvider ..|> SyncProvider
    LocalFolderSyncProvider ..|> SyncProvider
```

`ConflictKind` assume `'concurrent_edit' | 'edit_vs_delete'`. `SyncConflict` é uma entidade operacional estritamente **Local-Only** (jamais incluída em `sync-manifest.json`). `HlcTimestamp` é uma string `TEXT` lexicograficamente comparável no formato `<14-digit-wallMs>-<4-hex-counter>-<deviceId>`.

### 2.1 Envelope de Empacotamento E2EE (`sync-manifest.json` e `blobs/<contentHash>`)

- **`sync-manifest.json`:** `schemaVersion: 1`, `etag` (controle otimista `Y-10`), `encryption: { algorithm: 'AES-256-GCM' | 'none', keyId, nonceBase64 }`, `items` (14 tabelas primárias sincronizáveis), `tombstones` e `blobs/<contentHash>`.
- **Cifragem ponta a ponta (`AES-256-GCM`):** cada blob cifrado usa nonce CSPRNG de 96 bits (`nonceBase64`) e chave mestre mantida exclusivamente no OS Keyring (`SEC-01`).

## 3. Máquina de Estados de um Item Sincronizável

```mermaid
stateDiagram-v2
    [*] --> DirtyLocal : criação / edição / envio à lixeira / restauração local
    DirtyLocal --> Synced : push bem-sucedido (baseRevision = revision)
    Synced --> DirtyLocal : edição local
    Synced --> Synced : pull fast-forward (apenas remoto mudou)
    DirtyLocal --> ConflictPending : pull detecta mudança concorrente (localHash != remoteHash)
    ConflictPending --> DirtyLocal : usuário resolve (KeepLocal / KeepRemote / Merge)
    Synced --> Tombstoned : exclusão permanente da lixeira (RN-15)
    DirtyLocal --> Tombstoned : exclusão permanente da lixeira
```

## 4. Algoritmo Canônico de Sufixo `_copy_n` ([[SRS#RF-103 — Cópias incrementadas|RF-103]])

```typescript
export function generateIncrementedCopyName(
  desiredName: string,
  existingActiveSiblingNames: Iterable<string>
): string {
  const occupied = new Set(
    Array.from(existingActiveSiblingNames, (n) => n.trim().toLocaleLowerCase())
  );
  const trimmed = desiredName.trim();
  if (!occupied.has(trimmed.toLocaleLowerCase())) {
    return trimmed;
  }
  const baseName = trimmed.replace(/_copy_\d+$/i, '');
  let counter = 1;
  while (occupied.has(`${baseName}_copy_${counter}`.toLocaleLowerCase())) {
    counter++;
  }
  return `${baseName}_copy_${counter}`;
}
```

## 5. Invariantes de Sincronização (`Y-01` a `Y-12`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `Y-01` | Apenas as 9 categorias de [[SRS#RF-93 — Dados sincronizados\|RF-93]] entram no `SyncManifest`; estatísticas, pontos fracos e índices RAG jamais são sincronizados. | `SyncOutboxCollector` | [[SRS#RF-93 — Dados sincronizados\|RF-93]], [[SRS#RN-21 — Dados derivados\|RN-21]] |
| `Y-02` | Credenciais de IA, tokens OAuth e configurações locais de dispositivo jamais são serializados em blobs de sincronização. | `SyncOutboxCollector` | [[SRS#RF-119 — Configurações locais\|RF-119]], [[SRS#RF-123 — Credenciais não sincronizadas\|RF-123]], [[SRS#RN-07 — Credenciais\|RN-07]], [[SRS#RN-26 — Configurações locais\|RN-26]] |
| `Y-03` | O domínio e o `SyncEngineService` dependem apenas da porta `SyncProvider`, sem qualquer referência direta à API do Google Drive. | Arquitetura Hexagonal (`BC-07`) | [[SRS#RF-94 — Provedor abstrato\|RF-94]], [[SRS#RF-95 — Google Drive\|RF-95]], [[SRS]] §21, §25 |
| `Y-04` | Quando `local.revision > local.baseRevision` e `remote.revision > local.baseRevision` com `local.contentHash != remote.contentHash`, nenhuma versão é sobrescrita automaticamente: um `SyncConflict` é criado preservando ambas. | `SyncEngineService` | [[SRS#RF-98 — Conflitos\|RF-98]], [[SRS#RF-104 — Conflitos pendentes\|RF-104]], [[SRS#RN-16 — Conflitos\|RN-16]] |
| `Y-05` | A existência de `SyncConflict`s pendentes bloqueia apenas o push das entidades em conflito, permitindo a sincronização normal de todas as demais entidades. | `SyncEngineService` | [[SRS#RF-104 — Conflitos pendentes\|RF-104]] |
| `Y-06` | Toda exclusão permanente gera um `Tombstone` com `lastRevision >= revision` anterior; um dispositivo nunca reenvia uma entidade cuja revisão seja `<= tombstone.lastRevision`. | `SyncEngineService` | [[SRS#RF-105 — Exclusões\|RF-105]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]], [[decisoes-sincronizacao#DY-02 — Tombstones para exclusões permanentes e lixeira sincronizada (RN-15 e RF-106)\|DY-02]] |
| `Y-07` | Envios à lixeira e restaurações na lixeira são propagados entre dispositivos preservando `TrashBatchId` e `trashedAt`. | `SyncEngineService` | [[SRS#RF-106 — Lixeira sincronizada\|RF-106]] |
| `Y-08` | A resolução em lote suporta `ReplaceAllWithLocal`, `ReplaceAllWithRemote` e `MergeAll` em uma única transação local. | `ConflictResolutionService` | [[SRS#RF-100 — Resolução em lote\|RF-100]] a [[SRS#RF-102 — Mesclar tudo\|RF-102]] |
| `Y-09` | Sempre que uma mesclagem produzir colisão de nome entre entidades irmãs ativas que exigem unicidade de nome, o nome da entidade mesclada recebe o menor sufixo livre `_copy_n` ($n \ge 1$). | `generateIncrementedCopyName` | [[SRS#RF-103 — Cópias incrementadas\|RF-103]], [[decisoes-sincronizacao#DY-04 — Algoritmo de mesclagem e convenção de renomeação _copy_n (RF-102 e RF-103)\|DY-04]] |
| `Y-10` | A atualização de `sync-manifest.json` no provedor remoto utiliza controle de concorrência otimista (`ETag` / `ifMatch`); se outro dispositivo atualizou o manifesto no meio da operação, o cliente refaz o ciclo de merge antes do upload. | `SyncProvider.uploadBlobsAndManifest` | [[SRS#RNF-05 — Integridade\|RNF-05]], [[SRS#RNF-06 — Confiabilidade da sincronização\|RNF-06]] |
| `Y-11` | Cada instalação admite no máximo um `GoogleAccountBinding` ativo por vez; desconectá-lo apaga apenas os tokens OAuth e mantém intactos todos os dados locais. | `GoogleIdentityService` | [[SRS#RF-107 — Conta Google única\|RF-107]], [[SRS#RF-108 — Desconexão Google\|RF-108]], [[SRS#RN-27 — Google\|RN-27]], [[SRS#RN-28 — Conta única\|RN-28]] |
| `Y-12` | Qualquer falha durante uma sessão de sincronização emite imediatamente o evento `SyncFailedNotice` para exibição na UI sem deixar transações parciais corrompidas. | `SyncEngineService` | [[SRS#RF-142 — Notificação de falha de sincronização\|RF-142]], [[SRS#RNF-05 — Integridade\|RNF-05]] |
