# Modelagem de Ciclo de Vida, Lixeira, Importação/Exportação e Backup (BC-06) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Registrar as decisões de projeto (`DL-01` a `DL-05`), especificar os casos de uso (`UC-47` a `UC-54`) e construir o Modelo de Domínio Tático de Ciclo de Vida, Lixeira, Importação/Exportação e Backup Local (`BC-06`), cobrindo `RF-109` a `RF-116`, `RF-133` a `RF-140`, `RN-17` e `RN-22` a `RN-25`, além de fechar a pendência `PA-03` de `modelo-dominio-questoes.md`.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/` mais atualização de `modelo-dominio-questoes.md`: (1) `docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md` resolvendo "estrutura da lixeira", detecção de duplicidade (`PA-03`), conflitos de importação e snapshots de backup; (2) `docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md` com os casos de uso `UC-47` a `UC-54`; (3) `docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md` com os agregados/serviços e invariantes `L-01` a `L-11`; (4) fechamento de `PA-03` em `modelo-dominio-questoes.md`.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `stateDiagram-v2`), PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-138 — Lixeira\|RF-138]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Padrões obrigatórios do SRS: intervalo padrão de backup = 30 minutos (`RF-110`); retenção padrão de backup = 2 dias (`RF-111`); backup pré-restauração obrigatório (`RF-116`, `RN-25`); credenciais nunca incluídas em backups (`RF-123`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de Ciclo de Vida, Importação e Backup (DL-01 a DL-05)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-109` a `RF-116`, `RF-123`, `RF-133` a `RF-140`, `RN-17`, `RN-22` a `RN-25`, §22, §23, §27), `modelo-dominio-questoes.md` (`PA-03`).
- Produces:
  - Arquivo `decisoes-ciclo-vida-importacao-backup` com 5 headings exatos:
    - `DL-01 — Estrutura unificada da Lixeira e política de retenção (RN-17)`
    - `DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)`
    - `DL-03 — Resolução de conflitos de importação e formatos suportados (RF-133 e RF-135)`
    - `DL-04 — Exportação seletiva e restauração segura (RF-136 e RF-137)`
    - `DL-05 — Arquitetura de Backup Local, snapshots completos e pré-restauração (RN-22 a RN-25)`

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: Ciclo de Vida, Lixeira, Importação/Exportação e Backup (BC-06)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 11 (`RF-109` a `RF-116`), seção 14 (`RF-133` a `RF-140`), seção 16 (`RN-17`, `RN-22` a `RN-25`), seções 22, 23 e 27 ("estrutura da lixeira") do [[SRS]] e pendência `PA-03` de [[modelo-dominio-questoes]].

---

### DL-01 — Estrutura unificada da Lixeira e política de retenção (RN-17)

**Contexto:** a seção 23 e a seção 27 do [[SRS]] pedem a definição da estrutura da lixeira; [[SRS#RF-138 — Lixeira|RF-138]] a [[SRS#RF-140 — Restauração da lixeira|RF-140]] e [[SRS#RN-17 — Lixeira|RN-17]] exigem que dados excluídos passem pela lixeira, possam ser restaurados ou excluídos permanentemente e respeitem uma política configurável de retenção, além de serem sincronizados ([[SRS#RF-106 — Lixeira sincronizada|RF-106]]).

**Decisão:**
- Todo agregado que suporta exclusão (`Discipline`, `Subject`, `Subtopic`, `Question`, `Simulation`, `Attempt`, `StudyMaterial`, `Skill`, `Conversation`) possui `lifecycle: LifecycleState` (`Active` | `Trashed { trashedAt, batchId: TrashBatchId }`).
- A visão unificada da lixeira é composta por projeções `TrashEntry` agrupadas por `TrashBatchId` (permitindo que uma cascata, como uma Disciplina excluída com 4 Assuntos, apareça como uma operação coesa ou por item, preservando a regra `K-06` de restauração).
- A política de retenção da lixeira (`TrashRetentionPolicy`, padrão configurável: `30 dias`) expurga automaticamente itens cujo `trashedAt` ultrapasse o limite configurado.
- Quando um item sofre **exclusão permanente** (manual via [[SRS#RF-139 — Exclusão permanente|RF-139]] ou por expiração da retenção), o registro local é removido e um `Tombstone` é gravado para propagação na sincronização ([[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

---

### DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)

**Contexto:** [[SRS#RF-134 — Detecção de duplicidade|RF-134]] exige detectar automaticamente possíveis questões duplicadas durante a importação, o que estava registrado como pendência `PA-03` em [[modelo-dominio-questoes]].

**Decisão:**
- O serviço `QuestionDuplicateDetector` calcula duas assinaturas para cada questão importada após normalização canônica do texto (remoção de espaços extras, pontuação periférica, tags HTML/Markdown básicas e conversão para minúsculas sem acentos):
  1. **Duplicata Exata (`ExactFingerprint`):** hash SHA-256 de `(type + normalizedPrompt + normalizedOptionsOrAnswer)`.
  2. **Duplicata Provável (`NearDuplicateSimilarity`):** similaridade de *trigramas de caracteres (Jaccard)* sobre `normalizedPrompt` $\ge 0{,}85$ contra questões existentes (`Active` ou `Trashed`).
- Sempre que um item importado apresentar correspondência `Exact` ou `NearDuplicate`, ele é sinalizado como `ImportConflict` antes da persistência.

**Resolve:** pendência `PA-03` de [[modelo-dominio-questoes]].

---

### DL-03 — Resolução de conflitos de importação e formatos suportados (RF-133 e RF-135)

**Contexto:** [[SRS#RF-133 — Importação|RF-133]] suporta JSON, CSV, TXT e formatos Anki (`.apkg` / TSV exportado), e [[SRS#RF-135 — Conflitos de importação|RF-135]] determina que, quando houver conflito durante importação, o usuário decida como proceder.

**Decisão:**
- A importação ocorre em duas fases dentro de uma `ImportSession`:
  1. **Fase de Parsing e Pré-validação:** adaptadores específicos convertem JSON, CSV, TXT ou Anki para `ImportCandidateQuestion[]`, validam a estrutura de `QuestionContent` e executam `QuestionDuplicateDetector`.
  2. **Fase de Resolução e Commit:** para cada conflito detectado (individualmente ou aplicando uma decisão para todos), o usuário escolhe uma `ImportConflictAction`:
     - `Skip` (ignorar a questão importada e manter a existente);
     - `ReplaceExisting` (atualizar o conteúdo/metadados da questão existente preservando seu `QuestionId` — alinhado à `R-05`);
     - `KeepBoth` (importar como uma nova questão independente com novo `QuestionId`).
- Nós temáticos referenciados no arquivo importado que ainda não existirem são criados automaticamente sob confirmação na mesma transação, e todas as questões novas recebem `origin.source = 'import'` e `approvalStatus = 'Approved'` (`Q-02`).

---

### DL-04 — Exportação seletiva e restauração segura (RF-136 e RF-137)

**Contexto:** [[SRS#RF-136 — Exportação|RF-136]] permite ao usuário selecionar quais dados exportar, e [[SRS#RF-137 — Restauração segura|RF-137]] exige preservar o estado atual antes de restaurar dados exportados ou backup.

**Decisão:**
- `ExportSelection` permite selecionar granularmente: disciplinas/assuntos/subassuntos específicos, questões (com filtro por tema/tags), simulados, tentativas, materiais e Skills, exportando em pacote aberto estruturado (`.studyapp.zip` / `.json`) ou formatos de intercâmbio (`CSV`, `JSON`). Credenciais nunca são exportadas ([[SRS#RF-123 — Credenciais não sincronizadas|RF-123]]).
- Toda operação de restauração de pacote exportado ou de snapshot de backup dispara **obrigatoriamente** a criação de um backup completo pré-restauração do estado atual antes de modificar qualquer dado ([[SRS#RF-116 — Backup pré-restauração|RF-116]], [[SRS#RF-137 — Restauração segura|RF-137]], [[SRS#RN-25 — Pré-restauração|RN-25]]).

---

### DL-05 — Arquitetura de Backup Local, snapshots completos e pré-restauração (RN-22 a RN-25)

**Contexto:** [[SRS#RF-109 — Backup automático|RF-109]] a [[SRS#RF-116 — Backup pré-restauração|RF-116]] e [[SRS#RN-22 — Backup|RN-22]] a [[SRS#RN-25 — Pré-restauração|RN-25]] definem que backups são locais, independentes da sincronização, representam snapshots completos do estado respaldado, possuem intervalo padrão de 30 minutos e retenção padrão de 2 dias.

**Decisão:**
- Um `BackupSnapshot` consiste em um arquivo local atômico e íntegro contendo:
  - cópia consistente do banco SQLite (gerada via `VACUUM INTO` / Online Backup API do SQLite para não bloquear transações em andamento);
  - manifesto do snapshot (`BackupManifest { id, trigger: 'scheduled' | 'manual' | 'pre_restore', createdAt, appVersion, sha256Checksum }`);
  - referências/arquivos locais de materiais e Skills instalados, **excluindo estritamente credenciais e segredos** ([[SRS#RF-123 — Credenciais não sincronizadas|RF-123]]).
- O agendador `BackupSchedulerService` executa a cada `intervalMinutes` (padrão `30`, [[SRS#RF-110 — Intervalo|RF-110]]) quando houve alteração no banco desde o último snapshot, e o `BackupRetentionService` remove automaticamente snapshots com idade superior a `retentionDays` (padrão `2 dias`, [[SRS#RF-111 — Retenção|RF-111]], [[SRS#RF-113 — Limpeza|RF-113]]).
~~~~

- [x] **Step 2: Verificar os 5 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-ciclo-vida-importacao-backup.md" -Pattern "^### DL-0[1-5] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `5`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md
git commit -m "docs: record modeling decisions DL-01 to DL-05 for lifecycle, import/export, and backup"
```

---

### Task 2: Especificar os Casos de Uso de Ciclo de Vida, Importação/Exportação e Backup (UC-47 a UC-54)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-109` a `RF-116`, `RF-133` a `RF-140`, `RN-17`, `RN-22` a `RN-25`), `decisoes-ciclo-vida-importacao-backup.md`.
- Produces: casos de uso `UC-47` a `UC-54` no arquivo `ciclo-vida-importacao-backup`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Casos de Uso: Ciclo de Vida, Lixeira, Importação/Exportação e Backup (BC-06)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Ciclo de Vida, Importação/Exportação e Backup (`BC-06`)**, cobrindo [[SRS#RF-109 — Backup automático|RF-109]] a [[SRS#RF-116 — Backup pré-restauração|RF-116]], [[SRS#RF-133 — Importação|RF-133]] a [[SRS#RF-140 — Restauração da lixeira|RF-140]], [[SRS#RN-17 — Lixeira|RN-17]] e [[SRS#RN-22 — Backup|RN-22]] a [[SRS#RN-25 — Pré-restauração|RN-25]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-47` | Consultar e restaurar itens da lixeira | [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RF-140 — Restauração da lixeira\|RF-140]], [[SRS#RN-17 — Lixeira\|RN-17]] | Visualizar itens excluídos na lixeira e restaurá-los ao estado ativo respeitando regras de hierarquia e lote. |
| `UC-48` | Excluir itens permanentemente ou expurgar lixeira por retenção | [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RF-139 — Exclusão permanente\|RF-139]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]], [[SRS#RN-17 — Lixeira\|RN-17]] | Destruir definitivamente itens da lixeira (manualmente ou por expiração da retenção) registrando tombstones para sincronização. |
| `UC-49` | Importar questões com detecção de duplicidade e resolução de conflitos | [[SRS#RF-08 — Importação de questões\|RF-08]], [[SRS#RF-133 — Importação\|RF-133]] a [[SRS#RF-135 — Conflitos de importação\|RF-135]] | Importar questões de JSON, CSV, TXT ou Anki, detectar duplicatas exatas/prováveis e aplicar a decisão do usuário. |
| `UC-50` | Exportar dados selecionados pelo usuário | [[SRS#RF-123 — Credenciais não sincronizadas\|RF-123]], [[SRS#RF-136 — Exportação\|RF-136]] | Exportar subconjuntos escolhidos de dados do aplicativo sem incluir credenciais. |
| `UC-51` | Executar backup automático local e limpeza por retenção | [[SRS#RF-109 — Backup automático\|RF-109]] a [[SRS#RF-113 — Limpeza\|RF-113]], [[SRS#RN-22 — Backup\|RN-22]] a [[SRS#RN-24 — Backup completo\|RN-24]] | Criar snapshots locais completos no intervalo configurado (padrão 30 min) e remover snapshots expirados (padrão 2 dias). |
| `UC-52` | Configurar intervalo e retenção de backups e da lixeira | [[SRS#RF-110 — Intervalo\|RF-110]], [[SRS#RF-111 — Retenção\|RF-111]], [[SRS#RF-117 — Configurações\|RF-117]], [[SRS#RF-138 — Lixeira\|RF-138]] | Ajustar os parâmetros de periodicidade e tempo de retenção de backups locais e da lixeira. |
| `UC-53` | Restaurar snapshot de backup integral com backup pré-restauração | [[SRS#RF-114 — Restauração\|RF-114]] a [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-137 — Restauração segura\|RF-137]], [[SRS#RN-25 — Pré-restauração\|RN-25]] | Criar automaticamente um snapshot do estado atual e restaurar integralmente o estado de um backup escolhido. |
| `UC-54` | Restaurar pacote de dados exportados com segurança | [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-136 — Exportação\|RF-136]], [[SRS#RF-137 — Restauração segura\|RF-137]], [[SRS#RN-25 — Pré-restauração\|RN-25]] | Preservar o estado atual em snapshot pré-restauração e incorporar ou restaurar dados de um arquivo exportado. |

## 3. Detalhamento dos Casos de Uso

### UC-47 — Consultar e restaurar itens da lixeira
1. O usuário abre a Lixeira e visualiza os itens `Trashed` com data de exclusão e tempo restante de retenção ([[SRS#RF-138 — Lixeira|RF-138]], [[SRS#RN-17 — Lixeira|RN-17]]).
2. O usuário seleciona um item (ou lote `TrashBatchId`) e solicita restaurar ([[SRS#RF-140 — Restauração da lixeira|RF-140]]).
3. Para nós da hierarquia de conhecimento, o sistema valida `K-06` (pai deve estar `Active` e ausência de colisão de nome ativo `K-04`), restaura o nó e seus descendentes do mesmo lote e emite o evento de restauração para sincronização ([[SRS#RF-106 — Lixeira sincronizada|RF-106]]).

### UC-48 — Excluir itens permanentemente ou expurgar lixeira por retenção
1. O usuário seleciona itens na lixeira e solicita exclusão permanente ([[SRS#RF-139 — Exclusão permanente|RF-139]]), ou o job automático identifica itens cujo `trashedAt` excedeu a política de retenção ([[SRS#RF-138 — Lixeira|RF-138]]).
2. O sistema remove fisicamente a entidade do banco local, limpa referências órfãs (ex.: desassocia um nó excluído permanentemente das questões — `D-06`) e registra um `Tombstone` com o ID e timestamp de exclusão para impedir que o item reapareça na sincronização ([[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

### UC-49 — Importar questões com detecção de duplicidade e resolução de conflitos
1. O usuário seleciona um arquivo nos formatos `JSON`, `CSV`, `TXT` ou `Anki` ([[SRS#RF-133 — Importação|RF-133]]).
2. O parser converte os registros e o `QuestionDuplicateDetector` verifica duplicidades exatas e prováveis ([[SRS#RF-134 — Detecção de duplicidade|RF-134]], [[decisoes-ciclo-vida-importacao-backup#DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)|DL-02]]).
3. Se houver conflitos, o sistema exibe o comparativo lado a lado e solicita a decisão do usuário (`Skip`, `ReplaceExisting` ou `KeepBoth` — [[SRS#RF-135 — Conflitos de importação|RF-135]]).
4. O sistema aplica as decisões e persiste as questões com `origin.source = 'import'`.

### UC-50 — Exportar dados selecionados pelo usuário
1. O usuário escolhe quais categorias e itens deseja exportar ([[SRS#RF-136 — Exportação|RF-136]]).
2. O sistema serializa os dados selecionados garantindo que nenhuma credencial ou token secreto seja incluído ([[SRS#RF-123 — Credenciais não sincronizadas|RF-123]]) e grava o arquivo no destino indicado.

### UC-51 — Executar backup automático local e limpeza por retenção
1. A cada intervalo configurado (padrão: `30 minutos` — [[SRS#RF-110 — Intervalo|RF-110]]), se houver alterações locais desde o último snapshot, o sistema gera um `BackupSnapshot` completo ([[SRS#RF-109 — Backup automático|RF-109]], [[SRS#RF-112 — Snapshot|RF-112]], [[SRS#RN-23 — Backup local|RN-23]], [[SRS#RN-24 — Backup completo|RN-24]]).
2. Em seguida, o sistema remove snapshots automáticos cuja idade supere a retenção configurada (padrão: `2 dias` — [[SRS#RF-111 — Retenção|RF-111]], [[SRS#RF-113 — Limpeza|RF-113]]).

### UC-52 — Configurar intervalo e retenção de backups e da lixeira
1. O usuário altera o intervalo de backup (`RF-110`), o período de retenção de backups (`RF-111`) ou o período de retenção da lixeira (`RF-138`).
2. O sistema valida valores positivos mínimos e reagenda os serviços locais.

### UC-53 — Restaurar snapshot de backup integral com backup pré-restauração
1. O usuário seleciona um `BackupSnapshot` disponível e solicita a restauração ([[SRS#RF-114 — Restauração|RF-114]]).
2. Antes de substituir o estado atual, o sistema cria obrigatoriamente um backup completo com gatilho `pre_restore` ([[SRS#RF-116 — Backup pré-restauração|RF-116]], [[SRS#RN-25 — Pré-restauração|RN-25]]).
3. O sistema verifica o checksum SHA-256 do snapshot selecionado, restaura integralmente o estado correspondente ([[SRS#RF-115 — Restauração integral|RF-115]]) e dispara a reconstrução assíncrona dos índices derivados caso necessário.

### UC-54 — Restaurar pacote de dados exportados com segurança
1. O usuário seleciona um pacote anteriormente exportado para restauração ([[SRS#RF-137 — Restauração segura|RF-137]]).
2. O sistema gera automaticamente um backup `pre_restore` do estado atual (`RN-25`) e aplica a restauração do pacote.
~~~~

- [x] **Step 2: Verificar os 8 casos de uso (`UC-47` a `UC-54`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\ciclo-vida-importacao-backup.md" -Pattern "^### UC-(4[7-9]|5[0-4]) — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `8`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md
git commit -m "docs: add use cases UC-47 to UC-54 for lifecycle, import/export, and backup"
```

---

### Task 3: Criar o Modelo de Domínio Tático de Ciclo de Vida, Importação e Backup

**Files:**
- Create: `docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-ciclo-vida-importacao-backup.md`, `ciclo-vida-importacao-backup.md`.
- Produces:
  - Arquivo `modelo-ciclo-vida-importacao-backup`;
  - Entidades e VOs `TrashEntry`, `TrashRetentionPolicy`, `ImportSession`, `ImportCandidateQuestion`, `DuplicateMatch`, `BackupSnapshot`, `BackupConfig`;
  - Invariantes `L-01` a `L-11`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
~~~~

- [x] **Step 2: Verificar as 11 invariantes (`L-01` a `L-11`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-ciclo-vida-importacao-backup.md" -Pattern "\| `L-(0[1-9]|1[0-1])` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `11`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md
git commit -m "docs: add tactical domain model for lifecycle, import/export, and backup (BC-06)"
```

---

### Task 4: Fechar pendência PA-03 em `modelo-dominio-questoes.md` e validar links

**Files:**
- Modify: `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md` (seção 9)

**Interfaces:**
- Consumes: `decisoes-ciclo-vida-importacao-backup.md` (`DL-02`).
- Produces: `PA-03` marcada como resolvida e 0 wikilinks quebrados.

- [x] **Step 1: Atualizar PA-03 em `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md`**

Substituir na seção `## 9. Pendências remanescentes`:
- De: `- **PA-03 — Critério de duplicidade na importação:** o que torna duas questões "possivelmente duplicadas" ([[SRS#RF-134 — Detecção de duplicidade|RF-134]]). Resolver na modelagem de importação.`
- Para: `- ~~**PA-03 — Critério de duplicidade na importação:**~~ Resolvido em [[decisoes-ciclo-vida-importacao-backup#DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)|DL-02]].`

- [x] **Step 2: Validar todos os wikilinks do plano**

Run:
```powershell
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-ciclo-vida-importacao-backup' = 'docs\StudyApp\decisions\decisoes-ciclo-vida-importacao-backup.md'
  'ciclo-vida-importacao-backup' = 'docs\StudyApp\modeling\usecases\ciclo-vida-importacao-backup.md'
  'modelo-ciclo-vida-importacao-backup' = 'docs\StudyApp\modeling\domain\modelo-ciclo-vida-importacao-backup.md'
  'modelo-dominio-questoes' = 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  if (Test-Path $targets[$k]) {
    $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
  }
}
$files = 'docs\StudyApp\decisions\decisoes-ciclo-vida-importacao-backup.md', 'docs\StudyApp\modeling\usecases\ciclo-vida-importacao-backup.md', 'docs\StudyApp\modeling\domain\modelo-ciclo-vida-importacao-backup.md', 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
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
Expected: `links quebrados: 0`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-questoes.md
git commit -m "docs: mark PA-03 as resolved in questions tactical model"
```

