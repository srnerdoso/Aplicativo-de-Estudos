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

