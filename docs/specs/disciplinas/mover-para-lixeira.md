---
title: Disciplinas — Mover para a Lixeira
mode: evolve
status: approved
updated_at: 2026-12-30
---

# Disciplinas — Mover para a Lixeira

## 1. Resumo (Memória)
- **Objetivo:** Mover uma disciplina ativa para a lixeira (*soft delete*, retenção padrão de 30 dias — `RF-01`, `RF-138`, `RN-17`, `UC-01`, `D-02`, `D-06`) em cascata atômica com todos os seus assuntos ativos (`K-05`), associando o mesmo `trashedAt` e o mesmo `TrashBatchId` à disciplina e aos assuntos cascateados, liberando o nome da disciplina entre ativas (`K-04`), preservando assuntos já na lixeira de lotes anteriores (`D-06`), rotacionando metadados de sync (`RN-21`) e publicando `discipline.trashed` e `subject.trashed` pós-`commit()`.
- **Fora de escopo:** Cascata para Subassuntos (ainda não implementados; o `TrashBatchId` já prepara `K-05`), exclusão definitiva (`RF-139`), restauração (`RF-140`, coberta em `restaurar.md`), remoção de questões vinculadas (`D-06`), toast de "Desfazer" na UI e resolução de conflitos multi-dispositivo (`BC-08`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `disciplineId` | `string` | Sim | Identificador único (UUID) não vazio após `trim` (`DisciplineId`). Identifica a disciplina estritamente por ID, nunca por nome. |
| `batchId` *(infra/Rust)* | `string` | Não | Quando informado via IPC, não vazio após `trim` (`TrashBatchId`); na aplicação é gerado via `IdGenerator` (fallback UUID no Rust). |
| `trashedAt` *(infra/Rust)* | `string` | Não | Timestamp ISO-8601 estrito com timezone obrigatório (`Z` ou `±HH:MM`, sem sufixo `[UTC]`, sem leap second `:60` e sem datas inexistentes); na aplicação é obtido via `Clock` (fallback `now_iso()` no Rust). |

- **Pré-condições:** A disciplina identificada por `disciplineId` deve existir e estar em estado `active`.

## 3. Processamento
- Validar `DisciplineId`, gerar `TrashBatchId` (`IdGenerator`) e obter `trashedAt` ISO-8601 estrito com timezone (`Clock`).
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Buscar a disciplina por `disciplineId`; se ausente, falhar com `DISCIPLINE_NOT_FOUND`.
- Validar que o estado atual da disciplina é `active`; se esse mesmo `disciplineId` já estiver em `trashed`, falhar com `INVALID_LIFECYCLE_TRANSITION` sem alterar `trashedAt`, `trashBatchId` nem qualquer assunto.
- Carregar os assuntos vinculados a `disciplineId` dentro da mesma transação e filtrar os assuntos `active` elegíveis à cascata via `KnowledgeHierarchyPolicy` (`K-05`). Assuntos dessa disciplina que já estejam em `trashed` (de lotes anteriores) são ignorados e preservam seus `trashedAt`, `trashBatchId` e metadados de sync originais (`D-06`).
- Executar `discipline.moveToTrash(batchId, trashedAt)` (acumula `discipline.trashed`) e, para cada assunto `active` selecionado, executar `subject.moveToTrash(batchId, trashedAt)` com o **mesmo `batchId` e `trashedAt`** (acumula `{ type: "subject.trashed", subjectId, disciplineId, batchId, trashedAt }`).
- Persistir atomicamente em três caminhos consistentes:
  1. **Aplicação TS → `TauriKnowledgeTransactionRunner` → `save_knowledge_batch` (Rust `IMMEDIATE`):** grava disciplina e assuntos cascateados no mesmo lote, mantendo `discipline_id` imutável no `ON CONFLICT(id) DO UPDATE` (`K-07`).
  2. **Comando Rust direto `trash_discipline` (`IMMEDIATE`):** executa a mesma cascata atômica em `disciplines` + `subjects` (para chamadas IPC diretas/testes de integração).
  3. **Cliente *in-memory* (`createInMemoryDisciplineIpcClient`):** espelha a mesma semântica atômica e validações.
- Em todos os registros alterados (`disciplines` e `subjects` cascateados), rotacionar metadados de sync (`RN-21`): `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision` distinta, recalcula `sync_content_hash` e atualiza `updated_at`.
- Coexistência na lixeira: disciplinas com nomes iguais e `disciplineId` distintos podem coexistir em `trashed`, cada uma com seu próprio `trashedAt` e `trashBatchId`; o nome da disciplina fica liberado entre ativas (`K-04`).
- Somente após o `commit()`, publicar no `InProcessEventBus` na ordem exata: `discipline.trashed` seguido de `subject.trashed` para cada assunto cascateado.

## 4. Saída
- **Retorno:**
  - **Aplicação TS:** `TrashDisciplineResult = { discipline: DisciplineDto; trashedSubjects: SubjectDto[] }`.
  - **Comando Rust `trash_discipline`:** `TrashDisciplineRecord { discipline: DisciplineRecord, trashed_subjects: Vec<SubjectRecord> }`.
- **UI:**
  - O botão **Mover para lixeira** aparece apenas no inspetor de disciplina ativa.
  - `TrashDisciplineModal` exibe o nome da disciplina, aviso de retenção de 30 dias, callout de preservação de questões e, **somente quando a disciplina possuir ao menos 1 assunto ativo**, exibe aviso com a contagem exata (singular `"1 assunto ativo"` / plural `"N assuntos ativos"`) que irá junto para a lixeira (omitindo a linha quando houver `0` assuntos ativos; sem mencionar subassuntos).
  - Após sucesso, o modal fecha, limpa `discipline:rename:<disciplineId>` e `subject:rename:<subjectId>` dos assuntos cascateados, remove `disciplineId` de `expandedIds` (preservando demais disciplinas expandidas), executa recarga pareada (`listDisciplines` + `listSubjects`) e **limpa a seleção polimórfica para `null`** (inspetor vazio, sobrescrevendo o fallback de 1ª raiz de `assuntos/listar.md`, sem toast de "Desfazer").
- **Efeitos colaterais:** Registro atualizado em `disciplines` e registros cascateados em `subjects` com metadados de sync rotacionados (`RN-21`), eventos `discipline.trashed` e `subject.trashed` emitidos pós-`commit()` e rascunhos órfãos removidos do `localStorage`. Questões vinculadas não são alteradas nem excluídas (`D-06`).
- **Em caso de erro:**
  - Disciplina ausente, já na lixeira, timestamp inválido ou falha de persistência em qualquer item do lote: rollback integral no SQLite (nem disciplina nem assuntos são alterados), `clearStaged()` no `TauriKnowledgeTransactionRunner`, zero eventos publicados, rascunhos preservados, seleção preservada e exibição de erro semântico no modal (`DISCIPLINE_NOT_FOUND`, `INVALID_LIFECYCLE_TRANSITION` ou erro genérico) com `isSubmitting === false`.
  - Falha na recarga pareada (`listDisciplines` ou `listSubjects`) após `trash()` já commitado: fecha o modal, limpa os rascunhos órfãos (disciplina + assuntos cascateados), remove `disciplineId` de `expandedIds`, limpa a seleção para `null` e exibe banner de erro de recarga (`RELOAD_AFTER_MUTATION`, com `loadError === null`) na página.

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Domínio: [Discipline.ts](../../../app/src/domain/knowledge/Discipline.ts), [lifecycle-state.ts](../../../app/src/domain/knowledge/lifecycle-state.ts), [trash-batch-id.ts](../../../app/src/domain/knowledge/trash-batch-id.ts)
  - Aplicação: [trash-discipline.ts](../../../app/src/application/knowledge/trash-discipline.ts), [knowledge-transaction-context.ts](../../../app/src/application/knowledge/knowledge-transaction-context.ts)
  - Infra/IPC: [tauri-discipline-ipc.ts](../../../app/src/infrastructure/knowledge/tauri-discipline-ipc.ts), [tauri-transaction-runner.ts](../../../app/src/infrastructure/knowledge/tauri-transaction-runner.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store/i18n: [TrashDisciplineModal.tsx](../../../app/src/presentation/components/TrashDisciplineModal.tsx), [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx), [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts), [pt-br.ts](../../../app/src/presentation/i18n/pt-br.ts)
- **Divergências / Pendências (Evolução):**
  1. **Cascata atômica (`K-05`) e retorno composto:** `trashDiscipline` (TS) ainda retorna `DisciplineDto` em vez de `TrashDisciplineResult` e não usa `KnowledgeHierarchyPolicy` + `saveKnowledgeBatch` com `Subject.moveToTrash`; `trash_discipline` (Rust) ainda retorna `DisciplineRecord` em vez de `TrashDisciplineRecord` e não cascateia `subjects`.
  2. **Eventos `subject.trashed` pós-`commit()`:** o caso de uso ainda não publica `subject.trashed` para os assuntos cascateados.
  3. **Rotação de sync em `subjects` (`RN-21`) e `K-07`:** `save_knowledge_batch` e `trash_discipline` (Rust) e o cliente *in-memory* precisam rotacionar `sync_*` nos assuntos cascateados, preservar assuntos já `trashed` (`D-06`) e manter `discipline_id` imutável no `ON CONFLICT(id) DO UPDATE`.
  4. **Modal e i18n:** `TrashDisciplineModal` e `pt-br.ts` ainda não possuem chaves singular/plural nem aviso condicional da contagem de assuntos ativos.
  5. **Pós-exclusão na UI:** `disciplines-store.ts` ainda seleciona a próxima disciplina (`pickSelectedId`) em vez de limpar a seleção polimórfica para `null`, não limpa `expandedIds`, não remove rascunhos `subject:rename:<subjectId>` dos assuntos cascateados e não executa recarga pareada (`listDisciplines` + `listSubjects`).

## 6. Casos de Teste

### Positivos
- [ ] **TP-01:** Mover disciplina ativa sem assuntos ativos (fixture com `≥2` disciplinas ativas) → retorna `{ discipline, trashedSubjects: [] }`, persiste `status: "trashed"`, `trashedAt` e `trashBatchId`, emite apenas `discipline.trashed` (`0` `subject.trashed`), remove da lista ativa e limpa a seleção polimórfica para `null` na UI.
- [ ] **TP-02:** Mover disciplina ativa `D1` com múltiplos assuntos ativos (fixture inclui outra disciplina ativa `D2` com assuntos ativos `S_D2`) (`K-05`) → em TS, Rust SQLite real (`save_knowledge_batch` e `trash_discipline`) e *in-memory*, `D1` e seus assuntos ativos vão para `trashed` com o **mesmo `trashBatchId` e `trashedAt`**, `disciplineId` preservado (`K-07`), `D2` e `S_D2` permanecem `active` intactos, e eventos são publicados na ordem exata `["commit", "discipline.trashed", "subject.trashed", ...]` com payload completo.
- [ ] **TP-03:** Disciplina com assuntos mistos (`active` + já `trashed` em lote anterior `B0`/`t0` com `updated_at` antigo fixo) (`D-06`) → executando com `B1 !== B0` e `t1 !== t0` (em TS e Rust SQLite real), apenas os assuntos `active` recebem `B1`/`t1` e rotação de sync; os previamente `trashed` mantêm `B0`, `t0`, `sync_revision`, `sync_base_revision`, `sync_content_hash` e `updated_at` intactos e não emitem `subject.trashed`.
- [ ] **TP-04:** Reuso de nome após envio à lixeira (`K-04`) → criar nova disciplina ativa com o mesmo nome *case-insensitive* (incluindo variação `NFC`/`NFD`) de uma disciplina `trashed` é permitido.
- [x] **TP-05:** Coexistência na lixeira com mesmo nome → mover disciplina ativa cujo nome já existe em outra disciplina `trashed` (ID distinto) é permitido, com `trashBatchId` e `trashedAt` próprios.
- [ ] **TP-06:** Limpeza de rascunhos órfãos pós-commit → mover para a lixeira uma disciplina que tinha `discipline:rename:<id>` e assuntos cascateados com `subject:rename:<subjectId>` remove todos esses rascunhos do `localStorage` após commit, preservando rascunhos de outras disciplinas/assuntos não afetados.
- [ ] **TP-07:** Aviso condicional integrado no `TrashDisciplineModal` (via `DisciplinesPage` com fixture mista: `active` + `trashed` + outra disciplina, e disciplina com `0 active` + `≥1 trashed`) → exibe singular (`"1 assunto ativo"`) ou plural (`"N assuntos ativos"`) contando estritamente os assuntos `active` da disciplina selecionada, e omite a linha quando `active === 0` (sem mencionar subassuntos).

### Negativos
- [ ] **TN-01:** `disciplineId` vazio/branco ou inexistente (incluindo passar o **nome** de uma disciplina existente, sobre banco não vazio com disciplinas e assuntos) → erro `INVALID_IDENTIFIER` / `DISCIPLINE_NOT_FOUND`, sem alterar `disciplines` nem `subjects` e sem eventos.
- [ ] **TN-02:** Tentar mover para a lixeira uma disciplina cujo mesmo `disciplineId` já está em `trashed` (com `batchId` e `trashedAt` novos distintos dos originais, em TS e Rust) → erro `INVALID_LIFECYCLE_TRANSITION`, preservando `trashedAt`, `trashBatchId` originais e quaisquer assuntos associados, sem escrita e sem evento.
- [ ] **TN-03:** `trashedAt` vazio, só espaços ou fora de ISO-8601 estrito com timezone (`Z`/`±HH:MM`, rejeitando `[UTC]`, `:60` e datas inválidas) → erro `INVALID_TRASH_TIMESTAMP` em `Discipline.moveToTrash`, `Subject.moveToTrash`, aplicação (`Clock`), `save_knowledge_batch`, `trash_discipline` (Rust) e *in-memory*, sem mutar `disciplines` nem `subjects`.
- [ ] **TN-04:** `TrashBatchId` vazio ou só espaços → erro `INVALID_IDENTIFIER` em domínio, aplicação (`IdGenerator`), `save_knowledge_batch`, `trash_discipline` (Rust) e *in-memory*, sem escrita parcial.
- [ ] **TN-05:** Erro pré-commit ou cancelamento na UI (`Cancelar`, `Escape`, clique no backdrop) → no erro pré-commit, modal permanece aberto com `ErrorBanner` e `isSubmitting === false`, preservando seleção e rascunhos (`discipline:rename:<id>` e `subject:rename:<subjectId>`); no cancelamento, fecha com `0` chamadas IPC preservando seleção e rascunhos.

### Violações
- [ ] **TV-01:** Atomicidade e ordem pós-`commit()` (TS e Rust) → falha no commit do `TauriKnowledgeTransactionRunner` chama `clearStaged()` e não publica eventos; no Rust, `save_knowledge_batch` falhando após escrever em `disciplines` executa rollback integral deixando status e snapshot de sync intactos em `disciplines` e `subjects`; no sucesso, ordem exata `["commit", "discipline.trashed", "subject.trashed", ...]`.
- [ ] **TV-02:** Rotação de metadados de sync (`RN-21`) e `K-07` em Rust (`save_knowledge_batch` e `trash_discipline`, partindo de `updated_at` inicial antigo fixo) → na disciplina e em cada assunto cascateado, `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision` distinta, recalcula `sync_content_hash` distinto, atualiza `updated_at > initial_updated_at` e mantém `discipline_id` imutável no `ON CONFLICT(id) DO UPDATE`; outra disciplina ativa e assuntos já `trashed` mantêm snapshot de sync intacto.
- [ ] **TV-03:** *Double-submit* rápido no `TrashDisciplineModal` (teste de componente) enquanto `isSubmitting` é verdadeiro → segunda confirmação ignorada (`1` única chamada) e fechamento por `Escape`/backdrop bloqueado durante envio.
- [ ] **TV-04:** Falha parcial na recarga pareada após `trash()` já commitado — testar **ambos** os casos (`listDisciplines` falha + `listSubjects` ok, e `listDisciplines` ok + `listSubjects` falha), partindo de seleção não-nula com outra disciplina ativa → `1` chamada de `trash`, modal desmontado, `isSubmitting === false`, rascunhos órfãos limpos (preservando rascunhos alheios), `disciplineId` removido de `expandedIds`, seleção polimórfica `null` e banner `RELOAD_AFTER_MUTATION` (`loadError === null`).
- [ ] **TV-05:** Seleção e árvore pós-exclusão na UI → mesmo com outras disciplinas ativas na árvore e outras disciplinas expandidas, após mover uma disciplina para a lixeira a seleção polimórfica fica estritamente `null` (inspetor vazio, sobrescrevendo o fallback de 1ª raiz), `disciplineId` sai de `expandedIds` preservando demais expandidas, sem toast "Desfazer", e o botão **Mover para lixeira** aparece apenas no inspetor de disciplina ativa.

## 7. Critérios de Aceitação
- [ ] **Domínio puro:** `Discipline.moveToTrash`, `Subject.moveToTrash` e `KnowledgeHierarchyPolicy` exigem estado `active`, validam `TrashBatchId` e `trashedAt` ISO-8601 estrito com timezone, transicionam para `trashed` e acumulam eventos sem dependências de framework/I/O
- [ ] **Aplicação e atomicidade (`K-05`):** `trashDiscipline` carrega disciplina e assuntos `active` via `KnowledgeHierarchyPolicy` dentro de `TransactionRunner`, aplica o mesmo `TrashBatchId` e `trashedAt`, persiste via `saveKnowledgeBatch`, retorna `TrashDisciplineResult` e publica `discipline.trashed` + `subject.trashed` estritamente pós-`commit()`
- [ ] **Persistência SQLite, IPC e paridade *in-memory* (`RN-21` / `D-06` / `K-07`):** `save_knowledge_batch`, `trash_discipline` (retornando `TrashDisciplineRecord`, em transação `IMMEDIATE`) e `createInMemoryDisciplineIpcClient` atualizam disciplina e assuntos `active` com mesmo `trash_batch_id`/`trashed_at`, rotacionam metadados de sync, mantêm `discipline_id` imutável, preservam assuntos previamente `trashed` intactos e retornam erro tipado sem `panic!` em testes com SQLite real
- [ ] **Modal de confirmação e i18n:** `TrashDisciplineModal` (com botão restrito ao inspetor de disciplina ativa) exibe nome da disciplina, aviso de retenção de 30 dias, callout de preservação de questões, aviso condicional singular/plural da contagem de assuntos ativos quando `> 0`, bloqueio durante envio e textos 100% em PT-BR
- [ ] **Pós-exclusão na UI:** limpa `discipline:rename:<id>` e `subject:rename:<subjectId>` dos assuntos cascateados somente pós-commit, remove `disciplineId` de `expandedIds`, executa recarga pareada (`listDisciplines` + `listSubjects`), limpa seleção polimórfica para `null` (inclusive em falha parcial de recarga pós-commit) e exibe banner `RELOAD_AFTER_MUTATION` em falha de recarga
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Mover para a Lixeira

## 8. Decisões da Entrevista
- **Q1 (Disciplina já na lixeira — spec original):** Como responder ao tentar mover para a lixeira um `disciplineId` que já está em `trashed`? → **Decisão:** Manter o erro estrito `INVALID_LIFECYCLE_TRANSITION` (preservando `trashedAt` e `trashBatchId` originais sem escrita).
- **Q2 (Timestamp ISO-8601 e rascunho órfão — spec original):** Validar formato ISO-8601 estrito com timezone de `trashedAt` e limpar eventual rascunho `discipline:rename:<id>` ao mover para a lixeira? → **Decisão:** Adotar ambos; na evolução, estender a limpeza pós-commit também para `subject:rename:<subjectId>` dos assuntos cascateados.
- **Q3 (Resiliência pós-commit e feedback na UI — spec original):** Como tratar falha na recarga pós-commit e exibir feedback após mover? → **Decisão:** Fechar o modal, limpar rascunhos, limpar seleção e exibir banner de recarga (`RELOAD_AFTER_MUTATION`) na página, sem toast/"Desfazer".
- **Q4 (Seleção pós-exclusão na UI — evolução):** Ao mover uma disciplina para a lixeira, a seleção deve recair para a próxima disciplina ou ficar vazia (`null`)? → **Decisão:** Padronizar com Assuntos — limpar a seleção polimórfica para `null` (inspetor vazio).
- **Q5 (Aviso de cascata no `TrashDisciplineModal` — evolução):** Exibir contagem de assuntos ativos no modal de confirmação? → **Decisão:** Sim, exibir a contagem exata (singular/plural) de assuntos ativos que vão junto quando `> 0` e omitir a linha quando `0`.
