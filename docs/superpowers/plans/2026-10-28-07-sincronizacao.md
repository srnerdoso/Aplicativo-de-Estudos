# Modelagem de Sincronização Multi-Dispositivo e Resolução de Conflitos (BC-07) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as decisões de engenharia de sincronização (`DY-01` a `DY-06`), especificar os casos de uso (`UC-55` a `UC-62`) e definir a Arquitetura e Modelo de Domínio Tático de Sincronização Multi-Dispositivo e Resolução de Conflitos (`BC-07`), cobrindo `RF-93` a `RF-108`, `RN-15`, `RN-16`, `RN-21`, `RN-27`, `RN-28` e a seção 21 do SRS.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/`: (1) `docs/StudyApp/decisions/decisoes-sincronizacao.md` resolvendo todos os itens de sincronização da seção 27 do SRS ("representação de versões", "tombstones para exclusões sincronizadas", "representação de conflitos", "algoritmo de mesclagem", "convenção `_copy_n`", "mecanismo de sincronização incremental", "resolução de concorrência"); (2) `docs/StudyApp/modeling/usecases/sincronizacao.md` com os casos de uso `UC-55` a `UC-62`; (3) `docs/StudyApp/architecture/arquitetura-sincronizacao.md` com o protocolo incremental, a porta `SyncProvider`, `GoogleDriveSyncProvider`, entidades de conflito e invariantes `Y-01` a `Y-12`.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `sequenceDiagram`, `stateDiagram-v2`), TypeScript para interfaces e algoritmos de mesclagem, PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-93 — Dados sincronizados\|RF-93]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Restrições mandatórias do SRS: Google Drive é apenas o primeiro provedor (`RF-95`, `SRS §25`); conflitos nunca descartam uma versão silenciosamente (`RN-16`, `RF-104`); estatísticas, pontos fracos e índices RAG não são sincronizados (`RN-21`); credenciais e configurações de dispositivo não são sincronizadas (`RN-07`, `RN-26`); uma única conta Google por instalação (`RF-107`, `RN-28`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de Sincronização e Conflitos (DY-01 a DY-06)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-sincronizacao.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-93` a `RF-108`, `RN-15`, `RN-16`, `RN-21`, `RN-26` a `RN-28`, §21, §25, §27).
- Produces:
  - Arquivo `decisoes-sincronizacao` com 6 headings exatos:
    - `DY-01 — Representação de versões e sincronização incremental`
    - `DY-02 — Tombstones para exclusões permanentes e lixeira sincronizada (RN-15 e RF-106)`
    - `DY-03 — Detecção de concorrência e isolamento de conflitos pendentes (RN-16 e RF-104)`
    - `DY-04 — Algoritmo de mesclagem e convenção de renomeação _copy_n (RF-102 e RF-103)`
    - `DY-05 — Escopo estrito de dados sincronizados vs excluídos da sincronização`
    - `DY-06 — Identidade Google única e desconexão sem perda de dados locais (RN-27, RN-28 e RF-108)`

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
  - `revision: number` (inteiro monotônico incrementado a cada mutação local);
  - `baseRevision: number` (última revisão confirmada em comum com o estado remoto);
  - `contentHash: string` (SHA-256 canônico do payload serializado);
  - `lastModifiedByDeviceId: string` e `updatedAt: Timestamp`.
- O estado remoto no `SyncProvider` mantém um arquivo de manifesto leve `sync-manifest.json` (listando `(entityType, entityId, revision, contentHash, updatedAt)` e os `Tombstone`s ativos) mais objetos/arquivos endereçados por conteúdo (`blobs/<contentHash>`).
- Na sincronização incremental, o cliente baixa apenas `sync-manifest.json`, compara com os `SyncItemDescriptor` locais e transfere exclusivamente os itens cujo `contentHash` mudou desde o último cursor sincronizado (`lastSyncCursor`).

---

### DY-02 — Tombstones para exclusões permanentes e lixeira sincronizada (RN-15 e RF-106)

**Contexto:** [[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RF-106 — Lixeira sincronizada|RF-106]] e [[SRS#RN-15 — Exclusões sincronizadas|RN-15]] exigem que mudanças na lixeira (envio à lixeira e restauração) e exclusões permanentes sejam propagadas entre dispositivos, impedindo que um item excluído permanentemente reapareça durante a sincronização.

**Decisão:**
- **Lixeira sincronizada (`RF-106`):** como `LifecycleState` (`Active` | `Trashed { trashedAt, batchId }`) faz parte do próprio agregado, mover para a lixeira ou restaurar incrementa `revision` e sincroniza normalmente como atualização de estado da entidade.
- **Exclusão permanente (`RN-15`):** quando um item é excluído permanentemente da lixeira (`UC-48`), o registro da entidade é apagado e substituído por um `Tombstone { entityType, entityId, lastRevision, deletedAt, deletedByDeviceId }`.
- Quando um dispositivo encontra um `Tombstone` remoto:
  - Se a versão local tinha `revision <= tombstone.lastRevision` (não foi modificada concorrentemente após a exclusão), o item local é removido silenciosamente.
  - Se a versão local foi editada ou restaurada concorrentemente em outro dispositivo (`local.revision > tombstone.lastRevision` com `baseRevision` anterior), registra-se um `SyncConflict` do tipo `EditVsDelete` para decisão explícita do usuário ([[SRS#RN-16 — Conflitos|RN-16]]).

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
- **Sincronizados (`RF-93`):** (1) questões; (2) disciplinas; (3) assuntos e subassuntos; (4) simulados; (5) tentativas; (6) histórico de conversas de IA; (7) arquivos e metadados de materiais/PDFs; (8) Skills; (9) configurações funcionais sincronizáveis (`SyncedSettings`).
- **Nunca sincronizados:** credenciais de IA e tokens OAuth (`RN-07`, `RF-123`); configurações locais de dispositivo como zoom, tamanho de fonte e responsividade (`RN-26`, `RF-119`); estatísticas, pontos fracos e índices vetoriais/FTS do RAG (`RN-21`, reconstruídos localmente); snapshots de backup local (`RN-22`).

---

### DY-06 — Identidade Google única e desconexão sem perda de dados locais (RN-27, RN-28 e RF-108)

**Contexto:** [[SRS#RF-107 — Conta Google única|RF-107]], [[SRS#RF-108 — Desconexão Google|RF-108]], [[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-27 — Google|RN-27]] e [[SRS#RN-28 — Conta única|RN-28]] definem que cada instalação usa uma única conta Google como identidade lógica e para o `GoogleDriveSyncProvider`, e que ao desconectar a conta os dados locais permanecem disponíveis.

**Decisão:**
- O vínculo com a conta Google (`GoogleAccountBinding { sub, email, displayName, connectedAt }`) é único por instalação (`RN-28`).
- Executar `disconnectGoogleAccount()`:
  1. Revoga e remove os tokens OAuth do `SecureStoragePort` local;
  2. Pausa o agendador de sincronização automática;
  3. **Preserva 100% do banco SQLite, materiais, questões, tentativas e configurações locais**, mantendo o aplicativo plenamente funcional em modo offline (`RF-108`, `RF-145`).
~~~~

- [x] **Step 2: Verificar os 6 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-sincronizacao.md" -Pattern "^### DY-0[1-6] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-sincronizacao.md
git commit -m "docs: record modeling decisions DY-01 to DY-06 for synchronization and conflicts"
```

---

### Task 2: Especificar os Casos de Uso de Sincronização (UC-55 a UC-62)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/sincronizacao.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-93` a `RF-108`, `RN-15`, `RN-16`, `RN-27`, `RN-28`), `decisoes-sincronizacao.md`.
- Produces: casos de uso `UC-55` a `UC-62` no arquivo `sincronizacao`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Casos de Uso: Sincronização Multi-Dispositivo e Resolução de Conflitos (BC-07)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Sincronização Multi-Dispositivo (`BC-07`)**, cobrindo [[SRS#RF-93 — Dados sincronizados|RF-93]] a [[SRS#RF-108 — Desconexão Google|RF-108]], [[SRS#RF-142 — Notificação de falha de sincronização|RF-142]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]], [[SRS#RN-16 — Conflitos|RN-16]], [[SRS#RN-27 — Google|RN-27]] e [[SRS#RN-28 — Conta única|RN-28]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-55` | Conectar conta Google única para identidade e sincronização | [[SRS#RF-95 — Google Drive\|RF-95]], [[SRS#RF-107 — Conta Google única\|RF-107]], [[SRS#RF-124 — Identidade Google\|RF-124]], [[SRS#RN-27 — Google\|RN-27]], [[SRS#RN-28 — Conta única\|RN-28]] | Autenticar uma única conta Google na instalação e habilitar o provedor de sincronização. |
| `UC-56` | Executar sincronização incremental automática ou manual | [[SRS#RF-93 — Dados sincronizados\|RF-93]], [[SRS#RF-94 — Provedor abstrato\|RF-94]], [[SRS#RF-96 — Sincronização automática\|RF-96]], [[SRS#RF-97 — Sincronização manual\|RF-97]], [[SRS#RN-21 — Dados derivados\|RN-21]] | Sincronizar alterações locais e remotas quando houver conectividade ou por comando manual do usuário. |
| `UC-57` | Propagar exclusões permanentes (Tombstones) e estado de lixeira | [[SRS#RF-105 — Exclusões\|RF-105]], [[SRS#RF-106 — Lixeira sincronizada\|RF-106]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]] | Garantir que itens movidos/restaurados na lixeira e exclusões permanentes sejam refletidos entre dispositivos sem ressurreição de itens apagados. |
| `UC-58` | Detectar conflitos e preservar sincronização parcial | [[SRS#RF-98 — Conflitos\|RF-98]], [[SRS#RF-104 — Conflitos pendentes\|RF-104]], [[SRS#RN-16 — Conflitos\|RN-16]] | Isolar entidades conflitantes preservando ambas as versões sem interromper a sincronização dos demais dados. |
| `UC-59` | Visualizar diferenças e resolver conflito individualmente | [[SRS#RF-99 — Visualização de diferenças\|RF-99]], [[SRS#RF-103 — Cópias incrementadas\|RF-103]], [[SRS#RN-16 — Conflitos\|RN-16]] | Inspecionar o diff entre a versão local e a remota e escolher manter local, manter remota ou mesclar. |
| `UC-60` | Resolver conflitos em lote (Substituir tudo ou Mesclar tudo) | [[SRS#RF-100 — Resolução em lote\|RF-100]] a [[SRS#RF-103 — Cópias incrementadas\|RF-103]] | Aplicar uma decisão em lote para todos os conflitos pendentes, gerando sufixos `_copy_n` quando houver colisão de nomes. |
| `UC-61` | Desconectar conta Google preservando dados locais | [[SRS#RF-108 — Desconexão Google\|RF-108]], [[SRS#RF-145 — Operação offline\|RF-145]] | Desvincular a conta Google e remover tokens OAuth mantendo todos os dados locais acessíveis offline. |
| `UC-62` | Notificar imediatamente falha de sincronização | [[SRS#RF-142 — Notificação de falha de sincronização\|RF-142]], [[SRS#RNF-06 — Confiabilidade da sincronização\|RNF-06]] | Alertar o usuário imediatamente caso uma sincronização falhe por erro de rede, autenticação ou armazenamento remoto. |

## 3. Detalhamento dos Casos de Uso

### UC-55 — Conectar conta Google única para identidade e sincronização
1. O usuário inicia a conexão com sua conta Google ([[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-27 — Google|RN-27]]).
2. Se já houver uma conta conectada, o sistema impede a adição de uma segunda conta simultânea ([[SRS#RF-107 — Conta Google única|RF-107]], [[SRS#RN-28 — Conta única|RN-28]]).
3. Após autorização OAuth, os tokens são gravados exclusivamente no `SecureStoragePort` local (`RN-07`) e a sincronização inicial (`UC-56`) é disparada.

### UC-56 — Executar sincronização incremental automática ou manual
1. Quando o dispositivo detecta conectividade e alterações pendentes ([[SRS#RF-96 — Sincronização automática|RF-96]]) ou quando o usuário aciona o botão de sincronizar ([[SRS#RF-97 — Sincronização manual|RF-97]]), o `SyncEngineService` consulta a porta `SyncProvider` ([[SRS#RF-94 — Provedor abstrato|RF-94]]).
2. O motor compara os descritores locais e remotos dos 9 tipos de dados sincronizados ([[SRS#RF-93 — Dados sincronizados|RF-93]]).
3. Itens sem conflito são baixados/enviados incrementalmente; após receber novos materiais ou tentativas, os serviços locais de `BC-03` e `BC-04` atualizam as estatísticas e índices RAG derivados em segundo plano ([[SRS#RN-21 — Dados derivados|RN-21]]).

### UC-57 — Propagar exclusões permanentes (Tombstones) e estado de lixeira
1. Mudanças de `LifecycleState` (`Active` ↔ `Trashed`) são sincronizadas como revisões da entidade ([[SRS#RF-106 — Lixeira sincronizada|RF-106]]).
2. Exclusões permanentes são propagadas via registros `Tombstone` no manifesto de sincronização ([[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

### UC-58 — Detectar conflitos e preservar sincronização parcial
1. Quando um item foi modificado tanto localmente quanto remotamente desde a `baseRevision` com `contentHash` distintos, o `SyncEngineService` cria um registro `SyncConflict` contendo ambas as versões intactas ([[SRS#RF-98 — Conflitos|RF-98]], [[SRS#RN-16 — Conflitos|RN-16]]).
2. Os demais itens não conflitantes prosseguem normalmente até a conclusão da sessão ([[SRS#RF-104 — Conflitos pendentes|RF-104]]).

### UC-59 — Visualizar diferenças e resolver conflito individualmente
1. O usuário abre um conflito pendente e visualiza as diferenças lado a lado entre a versão local e a versão remota ([[SRS#RF-99 — Visualização de diferenças|RF-99]]).
2. O usuário escolhe `KeepLocal`, `KeepRemote` ou `Merge`; o sistema aplica a resolução, incrementa a `revision` e remove o item da fila de conflitos.

### UC-60 — Resolver conflitos em lote (Substituir tudo ou Mesclar tudo)
1. Diante de múltiplos conflitos pendentes, o usuário aciona a resolução em lote ([[SRS#RF-100 — Resolução em lote|RF-100]]):
   - **Substituir tudo por um lado escolhido** (`ReplaceAllWithLocal` ou `ReplaceAllWithRemote` — [[SRS#RF-101 — Substituir tudo|RF-101]]); ou
   - **Mesclar tudo** (`MergeAll` — [[SRS#RF-102 — Mesclar tudo|RF-102]]).
2. Na mesclagem, sempre que duas entidades distintas colidirem em nome onde nomes duplicados não podem coexistir, o sistema renomeia a cópia conflitante com `_copy_1`, `_copy_2`, etc. ([[SRS#RF-103 — Cópias incrementadas|RF-103]], [[decisoes-sincronizacao#DY-04 — Algoritmo de mesclagem e convenção de renomeação _copy_n (RF-102 e RF-103)|DY-04]]).

### UC-61 — Desconectar conta Google preservando dados locais
1. O usuário solicita desconectar sua conta Google ([[SRS#RF-108 — Desconexão Google|RF-108]]).
2. O sistema remove os tokens de autenticação do cofre local, desativa a sincronização em nuvem e preserva integralmente todos os dados locais para uso offline contínuo.

### UC-62 — Notificar imediatamente falha de sincronização
1. Caso ocorra falha de rede, expiração de token ou erro do provedor durante `UC-56`, o sistema aborta a transação remota de forma atômica, mantém as alterações locais na fila de pendências e exibe notificação imediata ao usuário com o diagnóstico da falha ([[SRS#RF-142 — Notificação de falha de sincronização|RF-142]]).
~~~~

- [x] **Step 2: Verificar os 8 casos de uso (`UC-55` a `UC-62`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\sincronizacao.md" -Pattern "^### UC-(5[5-9]|6[0-2]) — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `8`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/sincronizacao.md
git commit -m "docs: add use cases UC-55 to UC-62 for synchronization and conflict resolution"
```

---

### Task 3: Criar a Especificação de Arquitetura e Modelo Tático de Sincronização

**Files:**
- Create: `docs/StudyApp/architecture/arquitetura-sincronizacao.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-sincronizacao.md`, `sincronizacao.md`, `context-map.md`.
- Produces:
  - Arquivo `arquitetura-sincronizacao`;
  - Entidades e VOs `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `ConflictDiffView`, `SyncManifest`, `GoogleAccountBinding`;
  - Invariantes `Y-01` a `Y-12`;
  - Portas `SyncProvider`, `ConflictMergePolicy`, `IncrementedCopyNameGenerator`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
        +Int revision
        +Int baseRevision
        +String contentHash
        +String lastModifiedByDeviceId
        +DateTime updatedAt
    }

    class Tombstone {
        <<Value Object>>
        +SyncEntityType entityType
        +String entityId
        +Int lastRevision
        +DateTime deletedAt
        +String deletedByDeviceId
    }

    class SyncConflict {
        <<Aggregate Root>>
        +ConflictId id
        +SyncEntityType entityType
        +String entityId
        +ConflictKind kind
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

    GoogleDriveSyncProvider ..|> SyncProvider
```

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
~~~~

- [x] **Step 2: Verificar as 12 invariantes (`Y-01` a `Y-12`) e validar todos os wikilinks**

Run:
```powershell
Select-String -Path "docs\StudyApp\architecture\arquitetura-sincronizacao.md" -Pattern "\| `Y-(0[1-9]|1[0-2])` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-sincronizacao' = 'docs\StudyApp\decisions\decisoes-sincronizacao.md'
  'sincronizacao' = 'docs\StudyApp\modeling\usecases\sincronizacao.md'
  'arquitetura-sincronizacao' = 'docs\StudyApp\architecture\arquitetura-sincronizacao.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\decisions\decisoes-sincronizacao.md', 'docs\StudyApp\modeling\usecases\sincronizacao.md', 'docs\StudyApp\architecture\arquitetura-sincronizacao.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: `12` na primeira linha e `links quebrados: 0` na última.

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/architecture/arquitetura-sincronizacao.md
git commit -m "docs: add synchronization architecture and conflict resolution model (BC-07)"
```

