# Levantamento — Assuntos (`Subject`) | Requisitos, Specs e Impacto em Código

> **Arquivo temporário de referência (não versionado)** — consolidado antes de iniciar `studyapp-feature-spec` para Assuntos (`docs/specs/assuntos/`) e evolução das specs de Disciplinas (`docs/specs/disciplinas/`).
> **Data:** 2026-12-29
> **Branch atual:** `dev`
> **Índice GitNexus usado:** `studyapp` (`/workspace/Aplicativo de Estudos`), commit `8f304600`, `current` (3.650 nós | 7.735 arestas | 33 clusters | 321 fluxos)

---

## 1. Requisitos Formais (`docs/StudyApp/requirements/SRS.md`)

### Diretos (`BC-01`)
- **`RF-02` — Gerenciamento de assuntos** (`SRS.md#L104-L105`): criar, editar e excluir assuntos **vinculados às disciplinas**.
- **`RF-03` — Gerenciamento de subassuntos** (`SRS.md#L107-L108`): criar, editar e excluir subassuntos (filhos de Assunto, conforme `D-01`).
- **`RF-04` — Associação de questões** (`SRS.md#L110-L111`): questão associada a `0..*` disciplinas, assuntos e subassuntos.
- **`RF-05` — Questões sem classificação** (`SRS.md#L113-L114`): questões sem classificação são válidas (inclui questões cujos assuntos vinculados estejam na lixeira).

### Transversais (outros BCs)
- **Simulados (`BC-02`):** `RF-20` (mistura de assuntos — `SRS.md#L180-L181`), `RF-32` (resultado por assunto/subassunto — `SRS.md#L236-L237`).
- **Desempenho e IA (`BC-03` / `BC-05`):** `RF-36` (dimensão estatística por assunto — `SRS.md#L259-L260`), `RF-37`–`RF-40` (pontos fracos por nó temático), `RF-42` (evolução por assunto — `SRS.md#L290`), `RF-43` (filtro de erradas), `RF-48` (IA sugerir assuntos — `SRS.md#L310`).
- **Materiais / RAG (`BC-04`):** `RF-81`, `RF-82`, `RN-08` (material único associado a múltiplos assuntos sem duplicar — `SRS.md#L428-L437`).
- **Sincronização (`BC-07`):** `RF-93` (assuntos sincronizam — `SRS.md#L479`), `RF-103` (colisão de nome gera `_copy_n` — `SRS.md#L509-L510`), `RF-105`/`RF-106`/`RN-15` (tombstones e lixeira sincronizada).
- **Ciclo de Vida (`BC-06`):** `RF-136` (exportação granular), `RF-138`–`RF-140`, `RN-17` (lixeira, exclusão permanente e restauração — `SRS.md#L656-L664`).

---

## 2. Decisões de Projeto Formais (`docs/StudyApp/decisions/`)

- **`D-01` — Cardinalidade da hierarquia** (`decisoes-organizacao-conhecimento.md#L11-L25`): Assunto pertence a **exatamente 1** Disciplina (`N:1`); Disciplina tem `0..*` Assuntos; Assunto tem `0..*` Subassuntos. `N:M` descartado.
- **`D-02` — Fronteira dos agregados** (`decisoes-organizacao-conhecimento.md#L28-L41`): `Discipline`, `Subject` e `Subtopic` são **agregados independentes** ligados por ID (`KnowledgeTree` descartado).
- **`D-04` — Classificação temática múltipla** (`decisoes-organizacao-conhecimento.md#L65-L81`): questão guarda apenas os nós escolhidos; ancestrais são derivados; proibido associar nó + ancestral na mesma questão.
- **`D-06` — Exclusão com descendentes/questões** (`decisoes-organizacao-conhecimento.md#L99-L111`):
  - Mover nó para a lixeira move **em cascata** todos os descendentes `Active` com o **mesmo `TrashBatchId`**.
  - Questões **não** são excluídas; vínculos com nós `Trashed` são preservados mas ignorados na classificação efetiva (`Q-09`).
  - Restaurar nó exige **pai `Active`** e restaura somente descendentes do **mesmo `TrashBatchId`** (não ressuscita filhos já excluídos anteriormente em outro lote).
  - Exclusão permanente remove associações das questões ao nó.
- **Outros BCs:** `DS-05` (`allowMixedSubjects`), `DD-03` (pontos fracos por `Discipline`/`Subject`/`Subtopic`), `DM-01` (`StudyMaterial` → `KnowledgeNodeRef`), `DL-01`/`DL-05` (`TrashEntry` agrupada por `TrashBatchId` e `ExportSelection` granular), `DY-04` (`IncrementedCopyNameGenerator` com `_copy_n`).

---

## 3. Casos de Uso (`docs/StudyApp/modeling/usecases/`)

- **Direto (`BC-01`):** `UC-02 — Gerenciar assunto` (`organizacao-conhecimento.md#L122-L143`) — criar, editar e excluir assunto subordinado a uma disciplina (pré-condição: disciplina existente; regra `R-02`).
- **Indiretos/Transversais:**
  - `BC-01`: `UC-01` (exclusão cascata de disciplina), `UC-03` (subassunto exige assunto pai), `UC-04` e `UC-09` (classificação de questão).
  - `BC-02`: `UC-12` (simulado por critérios/mistura de assuntos) e resultado por assunto.
  - `BC-03`: `UC-21`, `UC-22`, `UC-25`, `UC-27`.
  - `BC-04`: `UC-30` (associar material), busca textual filtrada por assunto.
  - `BC-05`: `UC-42` (tutoria IA sobre assunto com RAG).
  - `BC-06`: `UC-47` (consultar e restaurar da lixeira validando `K-06` e `K-04`).

---

## 4. Modelos, Invariantes e Persistência

### Agregado `Subject` (`modeling/domain/modelo-dominio-questoes.md#L38-L125`)
- **Atributos:** `id: SubjectId`, `disciplineId: DisciplineId` (**imutável**), `name: NodeName`, `lifecycle: LifecycleState` (`Active` | `Trashed { trashedAt, batchId: TrashBatchId }`).
- **Comportamentos:** `create(disciplineId, name)`, `rename(name)`, `moveToTrash(batchId)`, `restore()`.
- **Serviços/Portas previstos no modelo:** `KnowledgeNodeReader`, `KnowledgeHierarchyPolicy` (`assertCanCreate`, `assertCanRename`, `collectForTrash`, `collectForRestore`), `ClassificationPolicy`.
- **Eventos no modelo (§7.1):** `KnowledgeNodesTrashed`, `KnowledgeNodesRestored` (não lista eventos individuais de criação/renomeação; no código atual de Disciplinas existem `discipline.created`, `discipline.renamed`, `discipline.trashed`, `discipline.restored`).
- **Referência inter-BCs (`context-map.md`):** `KnowledgeNodeRef { kind: 'discipline' | 'subject' | 'subtopic', id }`.

### Invariantes aplicáveis
- **Hierarquia (`K-01..K-07`):**
  - `K-01`: `NodeName` não vazio.
  - `K-02`: Assunto só é criado sob uma Disciplina existente e `Active`.
  - `K-03`: Subassunto só é criado sob um Assunto existente e `Active`.
  - `K-04`: Nomes únicos (*case-insensitive*) entre irmãos `Active` da **mesma Disciplina** (mesmo nome em disciplinas diferentes ou contra item `Trashed` é permitido).
  - `K-05`: Mover nó para a lixeira move descendentes `Active` com o mesmo `TrashBatchId`.
  - `K-06`: Restaurar nó exige pai `Active` e restaura descendentes do mesmo `TrashBatchId`.
  - `K-07`: O vínculo com o pai (`disciplineId`) é **imutável** após criação.
- **Transversais:** `Q-07..Q-09`, `S-04`, `P-09` (propagação `Subtopic -> Subject -> Discipline` sem contagem dupla), `M-03`, `L-01..L-03`, `Y-01`, `Y-07`, `Y-09`.

### Schema SQLite Formal (`architecture/persistencia-sqlite.md#L59-L70`)
```sql
CREATE TABLE subjects (
    id TEXT PRIMARY KEY,
    discipline_id TEXT NOT NULL REFERENCES disciplines(id),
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
- **Índices operacionais recomendados (padrão herdado de `disciplines`):**
  - Índice único parcial ASCII: `ON subjects (discipline_id, LOWER(TRIM(name))) WHERE lifecycle_status = 'active'` (complementado por checagem `NFC` + *lowercase* na transação Rust).
  - Índices auxiliares: `ON subjects (discipline_id)` e `ON subjects (trash_batch_id) WHERE trash_batch_id IS NOT NULL`.
- **Decisão operacional de desenvolvimento (registrada pelo usuário):** como o projeto ainda está em desenvolvimento, **não** será necessário criar migração v2 agora — atualizar `run_migrations` diretamente e **limpar o banco de teste/dev existente** (`.data/studyapp.db`) ao aplicar o novo schema.

---

## 5. O que Existe vs. Lacunas Não Documentadas

### Existe nas docs (atenção para não esquecer)
- `K-07`: **proibido** mover/reparentar um Assunto de uma Disciplina para outra.
- `K-04`: unicidade é **por Disciplina** e **apenas entre ativos**.
- `D-06` + `K-05`/`K-06`: exclusão de Assunto não apaga questões; restauração de Disciplina não ressuscita Assunto excluído antes em outro `TrashBatchId`; restauração de Assunto exige Disciplina pai `Active`.
- Conflito de nome na restauração: `L-03` permite `_copy_n` ou bloqueio; em `docs/specs/disciplinas/restaurar.md` (Q1) foi escolhido **bloqueio estrito** com rollback integral (`_copy_n` fica restrito a merge de Sync `Y-09`).

### Não existe nas docs formais (pontos a definir na entrevista `studyapp-feature-spec`)
- **Nenhuma spec viva** em `docs/specs/assuntos/`.
- **Sem DAG / pré-requisitos entre Assuntos:** hierarquia é árvore estrita de 3 níveis (`Discipline → Subject → Subtopic`).
- **Sem metadados extras:** sem descrição, cor, ícone, sigla/código ou ordenação manual (`order_index`).
- **Regras finas de `NodeName`:** não estão no SRS; herdar padrão fechado nas specs de Disciplinas (`trim`, `NFC`, colapso de espaços internos múltiplos, bloqueio de invisíveis/controle `Cc`/`Cf`/`\u2800`, limite de **120 caracteres**, unicidade *case-insensitive* preservando acentos).
- **Eventos de domínio de Assunto:** alinhar se seguimos eventos individuais (`subject.created`, `subject.renamed`, `subject.trashed`, `subject.restored`) +/ou eventos de lote (`KnowledgeNodesTrashed`/`Restored`).
- **UI/UX de Assuntos:** `seguranca-observabilidade-ui.md` não define telas/fluxos; definir onde Assuntos vivem (painel *Master-Detail* dentro de Disciplinas vs. tela própria, contadores, agrupamento de lote na lixeira).

---

## 6. Impacto nas Specs Vivas de Disciplinas (`docs/specs/disciplinas/`)

| Spec | Necessita alteração? | Motivo / Mudanças necessárias |
|---|---|---|
| `mover-para-lixeira.md` | **Sim (obrigatório)** | Remover "Cascata para Assuntos" de fora de escopo; cascatear `K-05` na mesma transação (`BEGIN IMMEDIATE`) para `subjects` `active` com o mesmo `TrashBatchId`/`trashedAt` + rotação sync (`RN-21`); preservar `subjects` já `trashed` de lotes anteriores (`D-06`); definir eventos pós-commit, aviso no `TrashDisciplineModal` e limpeza de rascunhos órfãos `subject:rename:<id>`. |
| `restaurar.md` | **Sim (obrigatório)** | Remover "Cascata para Assuntos" de fora de escopo; restaurar `K-06` atomicamente Disciplina + `subjects` `trashed` do mesmo `TrashBatchId` (ignorando outros lotes); validar `K-04` (`NFC`) no lote completo com rollback integral; rotacionar sync (`RN-21`), ajustar retorno/eventos pós-commit. |
| `listar.md` | **Opcional (decisão de UX)** | Hoje exclui contadores de assuntos por "ainda inexistirem" (Q1). Definir se `DisciplinesPage` exibe contador/lista de assuntos ativos e contagem do lote na Lixeira (`DL-01`). |
| `criar.md` | **Não** | Continua sem criar assuntos juntos. Padrão herdado para `assuntos/criar.md` (`NodeName` 120 chars/`NFC`, `useFormDraft`, resiliência pós-commit). |
| `renomear.md` | **Não** | `disciplineId` é imutável por ID (`K-07`) e `K-04` é por nível/pai. Padrão herdado para `assuntos/renomear.md` (*no-op* com mesmo nome exato, troca de caixa permitida, rascunho por ID). |

---

## 7. Análise de Impacto em Código (GitNexus — `studyapp`, índice `current`)

### Gargalos Arquiteturais Críticos
1. **Fronteira transacional TS ↔ Rust (`UnitOfWork`):**
   - `app/src/infrastructure/knowledge/tauri-transaction-runner.ts` hoje só coleta `disciplineRepository.getStagedRecords()` e envia `ipc.saveDisciplinesBatch(staged)`.
   - Com `K-05`/`K-06`, Disciplina + Assuntos precisam ser persistidos num **único IPC atômico** (`save_knowledge_batch` ou equivalente em `BEGIN IMMEDIATE`) para não quebrar rollback integral.
2. **`KnowledgeTransactionContext` (Risco `HIGH`):**
   - `app/src/application/knowledge/knowledge-transaction-context.ts` tem **9 dependentes diretos / 25 totais** (4 fluxos: `create`, `rename`, `trash`, `restore`). Adicionar `subjectRepository` exigirá atualizar `TauriKnowledgeTransactionRunner` e todos os stubs/mocks de `TransactionRunner` nos testes de Disciplinas.
3. **`DbState` em Rust:**
   - Atualmente definido dentro de `app/src-tauri/src/commands/disciplines.rs` (importado por `app/src-tauri/src/lib.rs`). Extrair para módulo compartilhado (`commands/mod.rs` ou `db/`) ao adicionar `commands/subjects.rs`.
4. **Adaptador in-memory (`disciplines-runtime.ts`):**
   - `createInMemoryDisciplineIpcClient()` em `app/src/presentation/composition/disciplines-runtime.ts` implementa `DisciplineIpcClient` fora do Tauri; qualquer extensão do contrato IPC precisa ser espelhada nele.

### Tabela Consolidada de Blast Radius

| Camada / Símbolo | Arquivo | Risco GitNexus | Diretos (`d=1`) / Total | Fluxos Afetados | Ação / Cuidado |
|---|---|---|---|---|---|
| `run_migrations` | `app/src-tauri/src/db/migrations.rs` | **CRITICAL** *(sharedAxes: MEDIUM)* | `3` / `35` | 30 (`Db`) | Adicionar DDL `subjects` + índices; limpar `.data/studyapp.db` (sem v2). |
| `trash_discipline` | `app/src-tauri/src/db/discipline_store.rs` | **CRITICAL** *(sharedAxes: MEDIUM)* | `10` / `10` | 10 (`Db`, `Commands`) | Cascata `K-05` em `subjects` `active` + preservação de lotes anteriores + sync `RN-21`. |
| `restore_discipline` | `app/src-tauri/src/db/discipline_store.rs` | **CRITICAL** *(sharedAxes: MEDIUM)* | `7` / `7` | 7 (`Db`, `Commands`) | Restauração `K-06` em lote com `subjects` + `K-04` (`NFC`) + rollback integral. |
| `save_disciplines_batch` | `app/src-tauri/src/db/discipline_store.rs` | **CRITICAL** *(sharedAxes: MEDIUM)* | `7` / `7` | 7 (`Db`, `Commands`) | Evoluir/complementar com batch atômico multi-entidade (`disciplines` + `subjects`). |
| `KnowledgeTransactionContext` | `app/src/application/knowledge/knowledge-transaction-context.ts` | **HIGH** *(sharedAxes: MEDIUM)* | `9` / `25` | 4 (`create`, `rename`, `trash`, `restore`) | Incluir `subjectRepository`; atualizar stubs de testes existentes. |
| `TauriDisciplineRepository` | `app/src/infrastructure/knowledge/tauri-discipline-repository.ts` | **MEDIUM** | `5` / `9` | 1 (`App`, 11 sub-fluxos) | Acoplado ao runner de transação, runtime e barrel `infrastructure/knowledge/index.ts`. |
| `DisciplineIpcClient` | `app/src/infrastructure/knowledge/tauri-discipline-ipc.ts` | **MEDIUM** *(lower-bound: 1 `dispatchBoundary`)* | `5` / `9` | 1 (`App`, 5 sub-fluxos) | Atualizar cliente Tauri e `createInMemoryDisciplineIpcClient`. |
| `KnowledgeHierarchyPolicy` | `app/src/domain/knowledge/knowledge-hierarchy-policy.ts` | **LOW** | `3` / `24` | 0 (via barrel `domain/knowledge/index.ts`) | Preservar métodos de `Discipline` e adicionar suporte a `Subject` (`K-02`, `K-04..K-06`). |
| `KNOWLEDGE_ERROR_CODES` / `KnowledgeDomainEvent` | `knowledge-errors.ts` / `knowledge-events.ts` | **UNKNOWN** *(validado manualmente)* | `0` no grafo | — | Consumidos em `tauri-discipline-ipc.ts` (`KNOWLEDGE_ERROR_CODE_SET`), `discipline-errors.ts` (`ERROR_CODE_TO_KEY`) e `i18n/pt-br.ts`. |
| `trashDiscipline` / `restoreDiscipline` | `app/src/application/knowledge/` | **LOW** | `1` / `1` cada | 5–6 sub-fluxos | Passar a orquestrar `subjectRepository` dentro do mesmo `UnitOfWork`. |
| `listDisciplines` | `app/src/application/knowledge/list-disciplines.ts` | **LOW** | `1` / `1` | 0 | Zero impacto se sem contador; altera `DisciplineDto` se exibir contagem. |
| `createDisciplineUseCases` / `TauriKnowledgeTransactionRunner` | `application/knowledge/index.ts` / `tauri-transaction-runner.ts` | **LOW** | `1–2` / `3–6` | `App` (11 sub-fluxos via `disciplines-runtime.ts`) | Ponto único de montagem em `disciplines-runtime.ts`. |
| `createDisciplinesStore` / `TrashDisciplineModal` | `presentation/stores/` / `presentation/components/` | **LOW** | `1` / `2` cada | `App` (`DisciplinesPage`) | Baixo acoplamento; seguro evoluir aviso de cascata e limpeza de rascunhos. |

### Reuso Direto (Sem Quebra)
- `NodeName`, `LifecycleState`, `TrashBatchId`, `DisciplineId`, `InProcessEventBus`, `useFormDraft`.

---

## 8. Referência de UI/UX no Figma (Design System & Telas)

> **Arquivo Figma oficial (SRS v1.0):** [StudyApp — Complete UI/UX Design (SRS v1.0)](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=0-1&p=f&t=3esLbmbS4BxdhCyZ-0) (`fileKey: Rzcs8ps4F6WX3pt1GXSL4s`)
> **Atenção:** `.agents/rules/design-anti-slop.md#L38` ainda aponta para um `fileKey` antigo (`ALFzlvfAcIZXnrZPIbNCJY`); usar o link acima como fonte visual para especificações e implementação.
> **Prints locais de referência (não versionados):** salvos em `docs/assuntos-figma-refs/` junto deste relatório para consulta direta pelos agentes especificadores e implementadores.

### 8.1 Mapa de Telas, Componentes e Prints Capturados

| Escopo | Página / Frame no Figma | `node-id` | Link Direto | Print Local (não versionado) |
|---|---|---|---|---|
| **Árvore de Conhecimento (Desktop 1440)** | `04 · Mod 2 — BC-01` → `[Desktop 1440] Knowledge DAG Graph Explorer` | `12:2750` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=12-2750) | `docs/assuntos-figma-refs/01-desktop-knowledge-explorer.png` |
| **Árvore de Conhecimento (Tablet 834)** | `04 · Mod 2 — BC-01` → `[Tablet 834] Knowledge DAG Graph Explorer` | `14:3113` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=14-3113) | `docs/assuntos-figma-refs/02-tablet-knowledge-explorer.png` |
| **Árvore de Conhecimento (Android 390)** | `04 · Mod 2 — BC-01` → `[Android 390] Knowledge DAG Graph Explorer` | `14:3705` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=14-3705) | `docs/assuntos-figma-refs/03-android-knowledge-explorer.png` |
| **Modal Exclusão Segura em Cascata (D-06)** | `04 · Mod 2 — BC-01` → `[Overlay · Modal] Safe DAG Deletion Confirmation (D-06)` | `14:3585` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=14-3585) | `docs/assuntos-figma-refs/04-modal-safe-deletion-d06.png` |
| **Componente `DAGTreeNode`** | `02 · Interactive Components & Shell` → `DAGTreeNode` (Collapsed / Expanded) | `8:118` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=8-118) | `docs/assuntos-figma-refs/08-component-dag-tree-node.png` |
| **Lixeira Unificada em Lote (Desktop 1440)** | `10 · Mod 8 — BC-06/07` → `D04 · Snapshots de Backup Local & Lixeira Unificada (30 Dias)` | `36:821` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=36-821) | `docs/assuntos-figma-refs/05-desktop-trash-unified.png` |
| **Lixeira Unificada em Lote (Tablet 834)** | `10 · Mod 8 — BC-06/07` → `T02 · Import/Export, Snapshots de Backup & Lixeira TrashBatchId` | `36:3546` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=36-3546) | `docs/assuntos-figma-refs/06-tablet-trash-batch.png` |
| **Lixeira Unificada em Lote (Android 390)** | `10 · Mod 8 — BC-06/07` → `M03 · Backups Locais, Import/Export & Lixeira 30 Dias` | `36:6776` | [Abrir no Figma](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=36-6776) | `docs/assuntos-figma-refs/07-android-trash.png` |

> **Páginas de fundação/componentes no mesmo arquivo:** `01 · Foundations & Variables` (`1:2`), `02 · Interactive Components & Shell` (`1:3` — `Button` `7:210`, `SegmentedTabs` `7:275`, `Badge` `7:303`, `DAGTreeNode` `8:118`, `DesktopSidebarRail` `8:1526`, `AndroidBottomNav` `8:1796`).

### 8.2 Elementos Visuais e Comportamentos Previstos para Assuntos no Figma

1. **Navegação e Estrutura da Tela (`12:2750`, `14:3113`, `14:3705`):**
   - Vive na seção **`02 · Conhecimento`** da sidebar (`DesktopSidebarRail`: `240px` expandido no Desktop / `64px` colapsado no Tablet; `AndroidBottomNav` item `Banco` no Mobile `390px`).
   - Layout **Master-Detail dividido por hairline vertical de `1px`** (`#D5CFC2`):
     - **Coluna esquerda (`464px` no Desktop):** Árvore hierárquica expansível usando `DAGTreeNode` (`8:118`), com cabeçalho mono de resumo (ex.: contadores de Disciplinas e Assuntos ativos) e indentação progressiva:
       - Nível 0 (`pl-0`): **Disciplina** — barra lateral `4px` (`#C94424` expandida / `#1B4D5C` recolhida), chevron, nome em `IBM Plex Sans SemiBold 14px`, metadado mono à direita (ex.: `2 ass`).
       - Nível 1 (`pl-[16px]`): **Assunto** — mesma anatomia de `DAGTreeNode`, subordinado visualmente à sua Disciplina, com estado selecionado destacado (`#DCE6E9` + barra lateral `#1B4D5C`).
       - Nível 2 (`pl-[32px]`): **Subassunto** *(escopo futuro)*.
     - **Coluna direita (Desktop) / Abaixo (Tablet/Android):** **Inspetor do Nó** com barra lateral esquerda `4px` em petróleo (`#1B4D5C`), eyebrow mono, nome `20px SemiBold`, linha de metadados (**Ancestrais / Disciplina pai imutável**, **Ciclo de Vida**) e barra de ações (ações de contexto + `Mover p/ Lixeira` em estilo `Danger`).
2. **Modal de Exclusão Segura em Cascata (`14:3585`):**
   - Retrata explicitamente a exclusão de um **Assunto** (`"Mover assunto para a Lixeira?"`), com:
     - Barra superior `4px` vermelha (`#B3321A`) + borda externa forte `1px` (`#141513`), `border-radius: 2px` (*sharp*).
     - Descrição clara listando o nó + quantos descendentes ativos vão no mesmo lote (retenção de 30 dias).
     - **Callout de Preservação (`QuestionPreservationNotice`):** fundo `#DCE6E9`, barra esquerda `4px` `#1B4D5C`, ícone `Shield`, garantindo que questões vinculadas **não** são excluídas e ficam como "Sem Classificação" até restauração. *(Padrão visual já implementado em `TrashDisciplineModal.tsx`!)*
     - Botões `Cancelar` (Ghost) + botão destrutivo com ícone `Trash` (`#F5DDD8` / borda `#B3321A`) explicitando o impacto da cascata no rótulo (ex.: para Disciplina com assuntos ativos, indicar os assuntos que irão juntos).
3. **Cartão de Lote na Lixeira (`36:821`, `36:3546`, `36:6776`):**
   - Agrupamento por `TrashBatchId` com badge estrutural de tipo/cascata, badge de dias restantes (`28 DIAS RESTANTES`), resumo dos descendentes movidos juntos, data/hora da exclusão e ações `Restaurar Lote` (`#1B4D5C`) e `Excluir` (futuro `BC-06`).
4. **Tokens Editorial Suíço Confirmados nos Frames:**
   - Light: fundo `#F4F1EA`, superfície `#EAE5D9`, elevado `#FAF8F4`, hairline `#D5CFC2`, borda forte `#141513`, texto `#141513`/`#4A4D46`/`#6E7269`, estrutural `#1B4D5C`/`#DCE6E9`, focal `#C94424`/`#F3DFD9`, perigo `#B3321A`/`#F5DDD8`, raio `2px` (`--radius-sharp`), zero sombras difusas/pills arredondadas.
   - Tipografia: `Newsreader SemiBold` (títulos), `IBM Plex Sans` (`Regular`/`Medium`/`SemiBold`), `IBM Plex Mono` (`11px`, `tabular-nums`, tracking `2%`/`8%`).

### 8.3 Divergências Críticas entre Figma vs. Docs Formais / Código Atual (Decidir na Spec!)

1. **Grafo DAG de Pré-requisitos vs. Árvore Estrita (`D-01` / `K-03`):**
   - O Figma (`12:2750`) desenha um *"Mapa Topológico Acíclico · Invariante Anti-Ciclo K-03"* com arestas tracejadas de pré-requisito e botão `+ Pré-requisito DAG`.
   - **Divergência:** Na especificação formal (`modelo-dominio-questoes.md`), `K-03` é criação de Subassunto sob Assunto ativo, e `D-01` define árvore estrita de 3 níveis **sem arestas de pré-requisito/DAG**.
   - **Diretriz sugerida:** **Não** implementar pré-requisitos DAG nem canvas topológico no módulo de Assuntos (aderir estritamente a `D-01`/`K-01..K-07`), mantendo apenas a árvore hierárquica + Inspetor do Nó.
2. **Conflito de Nome na Restauração (`_copy_n` vs. Bloqueio Estrito):**
   - O Figma (`36:821`) exibe no subtítulo da lixeira `"Valida K-04/K-06 ao restaurar (_copy_n se colisão)"`.
   - **Divergência:** Em `docs/specs/disciplinas/restaurar.md` (Q1), ficou fechado **bloqueio estrito com rollback integral** (`_copy_n` restrito ao merge de Sync `Y-09`).
   - **Diretriz sugerida:** Manter bloqueio estrito e ajustar a copy da UI (sem mencionar `_copy_n` na lixeira).
3. **Códigos Internos na Copy da UI (`DISC-01`, `SUBJ-01`, `D-06`, `K-05`, `RF-05`):**
   - O Figma usa códigos de requisitos/invariantes e prefixos sequenciais (`DISC-01`, `SUBJ-01`) como anotações de protótipo.
   - **Divergência:** O agregado `Subject` usa UUID (sem código curto sequencial no schema) e o protocolo do projeto proíbe expor IDs de spec na UI final — toda copy deve viver em `i18n/pt-br.ts` em linguagem natural para o estudante.
4. **Módulos Futuros Exibidos no Figma (Fora do Escopo de Assuntos):**
   - Abas `Banco (89)` e `Draft IA (1)`, nível `Subassunto`, badges de Ponto Fraco (`Sk 0.92`, `Recovered`), contagens de questões (`29 Q`), botão `Ver 18 Questões`, card de Material RAG (`MAT-01 · INDEXADO`) e exclusão permanente com Tombstone (`BC-06`) **ainda não existem** — não devem ser falsificados/mockados; omitir ou preparar espaço limpo para evolução futura.
5. **Telas/Controles Ausentes no Figma que Precisam Existir no CRUD de Assuntos:**
   - O Figma não desenha modais explícitos de **Criar Assunto** nem **Renomear Assunto**, nem a ação `Renomear` no Inspetor, nem a aba local de **Lixeira** dentro de Conhecimento (já que no v1.0 final a Lixeira fica em `Sync & Dados`).
   - **Padrão a herdar:** Reutilizar a anatomia Editorial Suíça já implementada em `DisciplineFormModal.tsx`, `TrashDisciplineModal.tsx` e nas abas `Ativas | Lixeira` de `DisciplinesPage.tsx` (enquanto `BC-06` não existe).
6. **Evolução da `DisciplinesPage.tsx` Atual:**
   - Hoje `DisciplinesPage.tsx` é uma lista plana de Disciplinas (Master) + painel de detalhes (Detail).
   - O Figma (`12:2750`) adota **Árvore Hierárquica expansível (`DAGTreeNode`)** na esquerda (Disciplina → Assuntos indentados `16px`) + **Inspetor do Nó** na direita. Decidir na entrevista se migramos `DisciplinesPage` para a árvore expansível do Figma agora ou mantemos Assuntos aninhados no painel direito.

---

## 9. Próximos Passos Sugeridos (Pós-`/compact`)

1. Rodar `studyapp-feature-spec` para criar `docs/specs/assuntos/`:
   - `criar.md`, `listar.md`, `renomear.md`, `mover-para-lixeira.md`, `restaurar.md`.
2. Evoluir (`mode: evolve`) as specs de Disciplinas afetadas:
   - `docs/specs/disciplinas/mover-para-lixeira.md` (`K-05`),
   - `docs/specs/disciplinas/restaurar.md` (`K-06`),
   - `docs/specs/disciplinas/listar.md` *(alinhar layout árvore/Master-Detail e contadores de assuntos)*.
3. Fechar na entrevista as decisões abertas:
   - **Layout UI/UX (base Figma `12:2750`):** evoluir `DisciplinesPage` para árvore hierárquica expansível (`DAGTreeNode`, `pl-4` nos Assuntos) + Inspetor do Nó à direita (sem grafo DAG de pré-requisitos), ou manter Assuntos dentro do painel de detalhes da Disciplina; onde ficam os CTAs `+ Novo Assunto` e `Renomear`,
   - **Lixeira antes de `BC-06`:** manter aba `Ativas | Lixeira` na própria tela de Conhecimento exibindo lotes de Disciplina+Assuntos e Assuntos avulsos (com aviso quando a Disciplina pai estiver na lixeira — `K-06`),
   - **Granularidade de eventos pós-commit na cascata** (`subject.trashed`/`restored` individuais vs. `KnowledgeNodesTrashed`/`Restored`),
   - **Copy do `TrashDisciplineModal` (`14:3585`)** explicitando a contagem de assuntos ativos que serão movidos juntos.
4. Ao partir para implementação: criar branch a partir de `origin/dev`, limpar `.data/studyapp.db` (sem migração v2), manter os prints em `docs/assuntos-figma-refs/` fora de commit e seguir `writing-plans` + TDD.
