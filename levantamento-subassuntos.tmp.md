# Levantamento Completo — Implementação de Subassuntos (`Subtopic`)

> **Arquivo temporário** mantido na branch `dev` (não versionado, não commitado, não adicionado ao `.gitignore`).
> **Data do levantamento:** 2026-12-31 *(revisado e validado por auditoria independente — Gemini Neon High)*
> **Repositório GitNexus:** `studyapp` (`/workspace/Aplicativo de Estudos`) — reindexado com sucesso (`3.731 nodes | 7.867 edges | 33 clusters | 328 flows`).

---

## 1. Documentação Mapeada (`docs/StudyApp/`)

### 1.1 Requisitos Funcionais e Regras de Negócio (`SRS.md`)
- **RF-03 — Gerenciamento de subassuntos:** O sistema deve permitir criar, editar e excluir subassuntos.
- **RF-01 / RF-02:** Disciplinas (nível 1) e Assuntos vinculados a Disciplinas (nível 2).
- **RF-04 / RF-05:** Associação de questões a zero ou várias disciplinas, assuntos e subassuntos; questões cujas associações apontam todas para nós na lixeira são tratadas como sem classificação.
- **RF-32 / RF-36 / RF-37 / RF-43:** Resultado do simulado por subassunto, dimensões estatísticas por subassunto (ancestrais derivados, sem dupla contagem), pontos fracos por nó e revisão de questões erradas por subassunto.
- **RF-81 / RF-136:** Associação de materiais a subassunto e exportação seletiva por subassunto.
- **RF-93 / RF-98 / RF-103 / RF-105 / RF-106 / RN-15:** Sincronização por item, conflitos, cópias incrementadas (`_copy_n` restrito ao Sync `DY-04`), propagação de exclusões e lixeira sincronizada (`lifecycle_status`/`trashed_at`/`trash_batch_id`).
- **RF-138 / RF-139 / RF-140 / RN-17:** Lixeira (*soft delete*, retenção padrão de 30 dias), exclusão permanente e restauração.
- **RN-21:** Segregação SQLite — `subtopics` é uma das **14 tabelas primárias sincronizáveis**.

### 1.2 Decisões de Projeto (`docs/StudyApp/decisions/`)
- **D-01 — Cardinalidade da hierarquia:** Cada Subassunto pertence a **exatamente um** Assunto (`N:1`, vínculo obrigatório); um Assunto possui `0..*` Subassuntos. Descartado `N:M`.
- **D-02 — Fronteira dos agregados:** `Discipline`, `Subject` e `Subtopic` são **agregados independentes** (referência ao pai apenas por ID). Invariantes entre nós ficam em `KnowledgeHierarchyPolicy`; operações multi-agregado executam em transação única (`TransactionRunner`).
- **D-04 — Classificação temática múltipla:** Questões armazenam nós explicitamente escolhidos (`discipline | subject | subtopic`), sem redundância nó + ancestral (`Q-07`, `Q-08` via `ClassificationPolicy`).
- **D-06 — Exclusão e Restauração em cascata (`TrashBatchId`):**
  - Mover um nó (`Discipline`, `Subject` ou `Subtopic`) para a lixeira move **em cascata** todos os descendentes ativos com o mesmo `TrashBatchId` e `trashedAt`.
  - Questões **não** são excluídas; associações a nós na lixeira são preservadas, mas ignoradas na classificação efetiva (`Q-09`).
  - Restaurar um nó restaura descendentes do **mesmo lote** (`TrashBatchId`); descendentes já na lixeira de lotes anteriores permanecem lá.
  - Restaurar um nó cujo pai está na lixeira **não é permitido** (pai deve ser restaurado primeiro).
- **Decisões cross-BC relevantes:**
  - `DL-01` / `DL-04` (lixeira unificada incluindo `Subtopic` e exportação seletiva);
  - `DY-01` / `DY-02` / `DY-04` / `DY-05` (envelope HLC, `RF-106` vs. tombstones `RN-15`, regra `_copy_n` para `Subtopic` no sync, grupo sincronizado 3);
  - `DD-02` / `DD-03` (pontos fracos/desempenho por nó).

### 1.3 Casos de Uso (`organizacao-conhecimento.md` e `ciclo-vida-importacao-backup.md`)
- **UC-03 — Gerenciar subassunto:** Criar, editar (renomear) e excluir (mover para lixeira) um subassunto vinculado a um assunto ativo.
- **UC-47 / RF-140:** Visualizar e restaurar itens na lixeira (retenção de 30 dias).

### 1.4 Modelo de Domínio Tático (`modelo-dominio-questoes.md`) e Invariantes
- **Agregado Raiz `Subtopic`:**
  - Atributos: `id: SubtopicId`, `subjectId: SubjectId` (imutável), `name: NodeName`, `lifecycle: LifecycleState`.
  - Comportamentos: `create(subjectId, name)`, `rename(name)`, `moveToTrash(batchId, trashedAt)`, `restore()`.
- **Invariantes aplicáveis:**
  - **K-01:** `NodeName` não vazio após `trim`; padronizado nas specs vivas com normalização `NFC`, colapso de espaços internos múltiplos, limite de **120 Unicode code points** (`[...sanitized].length` / `chars().count()`), e rejeição de caracteres invisíveis (`Cf`, `\u2800`) e de controle (`\n`, `\t`, `\r`) **antes do `trim()`** (sem `isRenameNoOp` mascarar `\t`/`\n`).
  - **K-03:** Um Subassunto só é criado sob um Assunto existente e `Active`.
  - **K-04:** Nomes únicos *case-insensitive* (`NFC`) entre irmãos ativos (Subassuntos do mesmo Assunto).
  - **K-05:** Mover um nó para a lixeira move todos os descendentes `Active` com o mesmo `TrashBatchId`.
  - **K-06:** Restaurar um nó exige pai `Active` e restaura os descendentes do mesmo `TrashBatchId`.
  - **K-07:** O vínculo com o pai (`subjectId`) é imutável após a criação.
  - **L-01 / L-02 / L-03 (Lixeira):** Nas specs vivas (`disciplinas/restaurar.md` Q1, `assuntos/restaurar.md` §1), ficou decidido **bloquear com `DUPLICATE_*_NAME`** na restauração local (restringindo `_copy_n` ao Sync `DY-04`), em vez de auto-renomear localmente como permite `L-03`.
  - **Eventos:** O modelo formal (§7.1) descreve eventos em lote, mas o código e as specs vivas adotaram eventos granulares por agregado (`discipline.*`, `subject.*`). Para `subtopic.*`, o payload carrega apenas `subjectId` (pai imediato, preservando fronteira `D-02`).

### 1.5 Schema SQLite Formal (`persistencia-sqlite.md`)
```sql
CREATE TABLE subtopics (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL REFERENCES subjects(id),
    name TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
```
- **Índices recomendados:**
  - `idx_subtopics_active_name_unique ON subtopics (subject_id, LOWER(TRIM(name))) WHERE lifecycle_status = 'active'` (proteção adicional ASCII; unicidade Unicode `NFC` garantida em transação Rust + TS).
  - `idx_subtopics_subject_id ON subtopics (subject_id)`.
  - `idx_subtopics_trash_batch_id ON subtopics (trash_batch_id) WHERE trash_batch_id IS NOT NULL`.

---

## 2. Mapa da Relação Disciplinas ↔ Assuntos ↔ Subassuntos

### 2.1 Domínio, Erros e Eventos (`BC-01`)
| Aspecto | Disciplina (Nível 1) | Assunto (Nível 2) | Subassunto (Nível 3 — Folha) |
|---|---|---|---|
| **Agregado / ID** | `Discipline` (`DisciplineId`) | `Subject` (`SubjectId`) | `Subtopic` (`SubtopicId`) |
| **Vínculo pai (`D-01`, `K-07`)** | Raiz (`null`) | `disciplineId` (obrigatório, imutável) | `subjectId` (obrigatório, imutável) |
| **Criação (`K-01..K-04`)** | Sem pai; único entre disciplinas `active` | Pai `Discipline` existente e `active` (`K-02`); único na `disciplineId` | Pai `Subject` existente e `active` (`K-03`, e `Discipline` avó `active`); único no `subjectId` |
| **Renomear (`K-01`, `K-04`, `K-07`)** | `active`; no-op se igual em `NFC` | `active` + `Discipline` `active`; no-op se igual | `active` + `Subject` `active` (+ `Discipline` `active`); no-op se igual |
| **Lixeira (`K-05`, `D-06`)** | Cascateia `Discipline` → `Subject[]` ativos → `Subtopic[]` ativos (mesmo `batchId`/`trashedAt`) | Cascateia `Subject` → `Subtopic[]` ativos (mesmo `batchId`/`trashedAt`); exige `Discipline` `active` | Move apenas o próprio `Subtopic` (folha); exige `Subject` `active` (+ `Discipline` `active`) |
| **Restaurar (`K-06`, `D-06`)** | Restaura `Discipline[]` + `Subject[]` + `Subtopic[]` do mesmo `batchId`; valida `K-04` nos 3 níveis | Exige `Discipline` `active`; restaura `Subject` + `Subtopic[]` do mesmo `batchId`; valida `K-04` nos 2 níveis | Exige `Subject` `active` (+ `Discipline` `active`); restaura apenas o `Subtopic`; valida `K-04` no `subjectId` |
| **Erros de Domínio (`KNOWLEDGE_ERROR_CODES`)** | `DUPLICATE_DISCIPLINE_NAME`, `DISCIPLINE_NOT_ACTIVE`, `DISCIPLINE_NOT_TRASHED` | `DUPLICATE_SUBJECT_NAME`, `SUBJECT_NOT_ACTIVE`, `SUBJECT_NOT_TRASHED` | `DUPLICATE_SUBTOPIC_NAME`, `SUBTOPIC_NOT_ACTIVE`, `SUBTOPIC_NOT_TRASHED` |
| **Erros de Aplicação (`APPLICATION_ERROR_CODES`)** | `DISCIPLINE_NOT_FOUND` | `SUBJECT_NOT_FOUND` | `SUBTOPIC_NOT_FOUND` |
| **Convenção de pai inativo** | — | Unificado em `DISCIPLINE_NOT_ACTIVE` | Reutilizar `SUBJECT_NOT_ACTIVE` (e `DISCIPLINE_NOT_ACTIVE` para avô) — **sem** `PARENT_SUBJECT_NOT_ACTIVE` |
| **Eventos pós-`commit()`** | `discipline.{created,renamed,trashed,restored}` | `subject.{created,renamed,trashed,restored}` | `subtopic.{created,renamed,trashed,restored}` — ordem estrita não-intercalada: `discipline.* → subject.* → subtopic.*` |

### 2.2 Impactos Diretos nas Especificações Existentes (`docs/specs/`)
1. **`disciplinas/mover-para-lixeira.md` e `assuntos/mover-para-lixeira.md`:**
   - **Quebra de contrato em Assuntos:** `trashSubject` deixa de retornar `SubjectDto` (`SubjectRecord`) e passa a retornar composto (`{ subject, trashedSubtopics }`). `trashDiscipline` adiciona `trashedSubtopics`.
   - **Cascata `K-05` em 3 níveis** com mesmo `TrashBatchId`/`trashedAt` e eventos ordenados sem intercalação.
   - **Limpeza de rascunhos órfãos:** limpar também `subtopic:rename:<subtopicId>` dos subassuntos cascateados.
   - **Modais (`TrashDisciplineModal`, `TrashSubjectModal`):** definir em entrevista a exibição de contagem de subassuntos ativos cascateados.
2. **`disciplinas/restaurar.md` e `assuntos/restaurar.md`:**
   - **Quebra de contrato em Assuntos:** `restoreSubject` deixa de retornar `SubjectDto` (`SubjectRecord`) e passa a retornar composto (`{ subject, restoredSubtopics }`). `restoreDiscipline` adiciona `restoredSubtopics`.
   - **Restauração em lote `K-06` em 3 níveis** + validação `K-04` (`NFC`) gerando `DUPLICATE_SUBTOPIC_NAME` com rollback integral.
   - **Guarda na Lixeira para Subassunto (3 estados):** (1) `Subject` e `Discipline` ativos → habilitado; (2) `Subject` `trashed` + `Discipline` ativa → desabilitado + atalho para `Subject`; (3) ambos `trashed` → definir em entrevista se atalho aponta para `Subject` ou `Discipline`. Atalho **"Ver em Ativas"** precisa expandir **2 níveis** (`Discipline` + `Subject`).
3. **`disciplinas/listar.md` e `assuntos/listar.md`:**
   - Carregamento *eager* passa de par para **trio** (`Promise.all([listDisciplines, listSubjects, listSubtopics])`) sob `loadSeq` (falha parcial em qualquer dos 3 falha a tela toda, sem contadores `"0"` falsos).
   - Seleção polimórfica de 3 tipos: `{ kind: "discipline" | "subject" | "subtopic", id } | null`.
   - `expandedIds` em 2 níveis (Disciplina e Assunto) com chaves tipadas/namespaced (`discipline:<id>` / `subject:<id>`).
   - Lixeira em 3 níveis com `disciplineNamesById`, `subjectNamesById` e `subjectDisciplineIdById`, estado vazio apenas quando `0` raízes nos **3** tipos, e definição em entrevista do resumo atenuado na linha da Disciplina na Lixeira (`"X assuntos · Y subassuntos"` vs. apenas diretos).
4. **`disciplinas/criar.md`, `disciplinas/renomear.md`, `assuntos/criar.md`, `assuntos/renomear.md`:**
   - Regras de domínio permanecem inalteradas, mas **todas sofrem impacto na store** pela recarga tripla pós-commit.

---

## 3. Impactos Técnicos e Coordenação com a Sessão Paralela de Assuntos

### 3.1 Estado Real de `dev` vs. Branches Paralelas de Assuntos
- **Em `dev` hoje:** existe apenas `disciplines` (`migrations.rs`, `save_disciplines_batch` / `saveDisciplinesBatch`). `save_knowledge_batch` e `Subject` **ainda não estão em `dev`**.
- **Em implementação paralela (outra sessão):** branches `feat/subject-domain-foundation` e `feat/subject-sqlite-foundation` estão introduzindo `Subject`, `subjects`, `app/src-tauri/src/db/knowledge_batch.rs`, `subject_store.rs`, `save_knowledge_batch`, seleção polimórfica e `expandedIds`.

### 3.2 Mapa de Camadas Impactadas (GitNexus + Auditoria)
| Camada | Arquivos / Símbolos Impactados | Natureza da Mudança |
|---|---|---|
| **Domínio (`app/src/domain/knowledge/`)** | `KnowledgeHierarchyPolicy` (24 dependentes upstream), `Discipline.ts`, `Subject.ts` *(em curso)*, `knowledge-errors.ts`, `knowledge-events.ts`, `lifecycle-state.ts`, `index.ts` | Novos `Subtopic`, `SubtopicId`; erros de domínio (`DUPLICATE_SUBTOPIC_NAME`, `SUBTOPIC_NOT_ACTIVE`, `SUBTOPIC_NOT_TRASHED`); eventos `subtopic.*`; `KnowledgeHierarchyPolicy` para 3 níveis. |
| **Aplicação (`app/src/application/`)** | `shared/application-error.ts` (`SUBTOPIC_NOT_FOUND`), `knowledge/knowledge-transaction-context.ts`, `trash-discipline.ts`, `restore-discipline.ts`, `trash-subject.ts` *(em curso)*, `restore-subject.ts` *(em curso)*, `index.ts` + novos casos de uso de `subtopic` | Estender `KnowledgeTransactionContext` com `subtopicRepository`; evoluir cascata/restauração para 3 níveis; criar `create/list/rename/trash/restoreSubtopic`. |
| **Infraestrutura TS (`app/src/infrastructure/knowledge/`)** | `tauri-discipline-ipc.ts` (3 dependentes, 11 processos em `App.tsx`), `tauri-discipline-repository.ts`, `tauri-transaction-runner.ts` | Adicionar `TauriSubtopicRepository`, IPC de subassuntos e incluir `subtopics` em `saveKnowledgeBatch` com `clearStaged()` nos **3** repositórios. |
| **Backend Rust / SQLite (`app/src-tauri/src/`)** | `db/migrations.rs`, `db/mod.rs`, `db/knowledge_batch.rs` *(em curso)*, `db/discipline_store.rs`, `db/subject_store.rs` *(em curso)*, `commands/mod.rs`, `commands/disciplines.rs`, `error.rs`, `lib.rs` | Adicionar tabela `subtopics` + índices em `migrations.rs`; adicionar `subtopic_store.rs` / `commands/subtopics.rs`; validar estado efetivo dos **3 níveis** (`K-04`/`K-06`/`K-07`) em `save_knowledge_batch` (`BEGIN IMMEDIATE`) usando `discipline_id` e `subject_id` persistidos + rotação `RN-21`. |
| **Apresentação (`app/src/presentation/`)** | `DisciplinesPage.tsx`, `disciplines-store.ts`, `disciplines-runtime.ts`, `discipline-errors.ts`, `lib/disciplines-view-state.ts`, `lib/discipline-rename.ts`, `TrashDisciplineModal.tsx`, `TrashSubjectModal.tsx` *(em curso)*, `i18n/pt-br.ts` | Carregamento triplo sob `loadSeq`, `subtopics[]`, seleção polimórfica de 3 tipos, `expandedIds` namespaced em 2 níveis, modais/inspetor de Subassunto e paridade no cliente *in-memory*. |

### 3.3 Estratégia de Coordenação com a Sessão Paralela de Assuntos
- **Pode rodar agora em paralelo (zero conflito):** entrevista `studyapp-feature-spec` e geração das **5 specs novas** em `docs/specs/subassuntos/`.
- **Deve aguardar o merge completo de Assuntos em `dev`:** toda implementação de código de Subassuntos e os PRs de evolução de `docs/specs/disciplinas/` e `docs/specs/assuntos/`.
- **Pontos de extensibilidade úteis para a sessão de Assuntos (se ainda em aberto):** payload nomeado em `saveKnowledgeBatch({ disciplines, subjects })`, `expandedIds` namespaced (`discipline:<id>` / `subject:<id>`), `RestoreFeedback` polimórfico e helpers agnósticos de entidade (`mapKnowledgeErrorToKey(error, kind)`).

---

## 4. Banco de Dados de Testes de Desenvolvimento

- **Localização identificada:** `.data/studyapp.db` (4.096 B), `.data/studyapp.db-wal` (86.552 B), `.data/studyapp.db-shm` (32.768 B).
- **Ação executada:** Todos os 3 arquivos foram **removidos com sucesso**.
- **Estratégia de schema:** Sem migração retrocompatível nesta fase; a tabela `subtopics` e seus índices entram diretamente em `run_migrations` (`app/src-tauri/src/db/migrations.rs`).

---

## 5. UI/UX — Figma

- **URL oficial do Figma:**
  https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=0-1&p=f&t=3esLbmbS4BxdhCyZ-0
- **Página inspecionada:** `04 · Mod 2 — BC-01 Conhecimento & Questões` (`node-id=1:5`)
- **Prints capturados (mantidos em `figma-prints-subassuntos/` na branch `dev`, sem versionar):**
  1. `figma-prints-subassuntos/01-desktop-knowledge-explorer.png` — `[Desktop 1440] Knowledge DAG Graph Explorer` (`node-id=12:2750`)
  2. `figma-prints-subassuntos/02-modal-safe-deletion-d06.png` — `[Overlay · Modal] Safe DAG Deletion Confirmation (D-06)` (`node-id=14:3585`)
  3. `figma-prints-subassuntos/03-android-knowledge-explorer.png` — `[Android 390] Knowledge DAG Graph Explorer` (`node-id=14:3705`)

### 5.1 Telas, Componentes e Divergências Figma × Specs Vivas (Pontos para Entrevista)
1. **Explorador de Conhecimento — Árvore em 3 níveis (`12:2750`):**
   - **Divergência crítica (ponto de entrevista):** O Figma coloca **`+ Novo Subassunto`** no **Header**, o que contradiz diretamente `docs/specs/assuntos/criar.md` (§7 Q3/Q4/Q6: botão exclusivo no **Inspetor** do pai ativo, pai fixo somente leitura e checkbox *"Criar mais"*).
   - **Árvore 3 níveis:** Disciplina (`N ass`) → Assunto (`N sub`) → Subassunto (folha, barra lateral azul-petróleo). *Atenção:* o mockup desenha chevron `>` em Subassuntos, mas **não deve ser implementado** pois Subassunto é nó folha.
   - **Inspetor do Subassunto:** Exibe título, **Ancestrais** (`Disciplina → Assunto`), **Ciclo de Vida** e botão `Mover p/ Lixeira`. *Atenção:* o mockup não desenha `Renomear`/`Restaurar` (que vêm das specs vivas) e exibe artefatos fora de escopo/proibidos na UI atual (Grafo DAG rotulado erroneamente como `K-03`, IDs de spec `D-01`/`K-05`/`RN-17`, códigos `DISC-01`/`SUBJ-01`/`SUBT-01`, `TrashBatchId`, score `Sk`, `18 Q` e card RAG).
2. **Modal de Exclusão Segura em Cascata (`14:3585`):**
   - Retrata especificamente o modal de **Assunto** (*"Mover assunto para a Lixeira?"*) com contagem de subassuntos ativos cascateados, retenção de 30 dias e callout de preservação de questões. Para **Subassunto** (folha), não há contagem de descendentes.
3. **Referência Mobile (`14:3705`):**
   - Layout 390px (o mockup omite `SUBJ` intermediários sob `DISC-02`/`DISC-03` por atalho visual; a UI real deve manter sempre os 3 níveis).
