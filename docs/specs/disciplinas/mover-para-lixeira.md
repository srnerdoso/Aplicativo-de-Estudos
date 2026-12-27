---
title: Disciplinas — Mover para a Lixeira
mode: recall
status: approved
updated_at: 2026-12-27
---

# Disciplinas — Mover para a Lixeira

## 1. Resumo (Memória)
- **Objetivo:** Mover uma disciplina ativa para a lixeira (*soft delete*, retenção padrão de 30 dias — `RF-01`, `RF-138`, `RN-17`, `UC-01`, `D-02`, `D-06`), associando `trashedAt` e um `TrashBatchId` único da operação (`K-05`), liberando o nome para novas disciplinas ativas (`K-04`), rotacionando metadados de sync (`RN-21`) e publicando `discipline.trashed` pós-`commit()`.
- **Fora de escopo:** Cascata para Assuntos e Subassuntos (ainda não implementados; o `TrashBatchId` já prepara `K-05`), exclusão definitiva (`RF-139`), restauração (`RF-140`, coberta em `restaurar.md`), remoção de questões vinculadas (`D-06`), toast de "Desfazer" na UI e resolução de conflitos multi-dispositivo (`BC-08`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `disciplineId` | `string` | Sim | Identificador único (UUID) não vazio após `trim` (`DisciplineId`). Identifica a disciplina estritamente por ID, nunca por nome. |
| `batchId` *(infra/Rust)* | `string` | Não | Quando informado via IPC, não vazio após `trim` (`TrashBatchId`); na aplicação é gerado via `IdGenerator` (fallback UUID no Rust). |
| `trashedAt` *(infra/Rust)* | `string` | Não | Timestamp ISO-8601 válido e parseável; na aplicação é obtido via `Clock` (fallback `now_iso()` no Rust). |

- **Pré-condições:** A disciplina identificada por `disciplineId` deve existir e estar em estado `active`.

## 3. Processamento
- Validar `DisciplineId`, gerar `TrashBatchId` (`IdGenerator`) e obter `trashedAt` em formato ISO-8601 válido (`Clock`).
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Buscar a disciplina por `disciplineId`; se ausente, falhar com `DISCIPLINE_NOT_FOUND`.
- Validar que o estado atual é `active`; se esse mesmo `disciplineId` já estiver em `trashed`, falhar com `INVALID_LIFECYCLE_TRANSITION` sem alterar `trashedAt` nem `trashBatchId`.
- Executar `discipline.moveToTrash(batchId, trashedAt)` (acumula `discipline.trashed`) e persistir em `disciplines` (`RN-21`), rotacionando `sync_base_revision` para a revisão anterior, gerando nova `sync_revision`, recalculando `sync_content_hash` e atualizando `updated_at`.
- Coexistência na lixeira: disciplinas com nomes iguais e `disciplineId` distintos podem coexistir em `trashed`, cada uma com seu próprio `trashedAt` e `trashBatchId`; o nome fica liberado entre ativas (`K-04`).
- Somente após o `commit()`, publicar `discipline.trashed` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `DisciplineDto` com `status: "trashed"`, `trashedAt` e `trashBatchId`. Na UI, o modal fecha, eventual rascunho de renomeação (`discipline:rename:<id>`) é limpo, a lista ativa é recarregada removendo o item e a seleção recai para o próximo item disponível (ou estado vazio), sem toast de "Desfazer".
- **Efeitos colaterais:** Registro atualizado em `disciplines` com metadados de sync rotacionados, evento `discipline.trashed` emitido pós-commit e rascunho `discipline:rename:<id>` removido do `localStorage`. Questões vinculadas não são alteradas nem excluídas (`D-06`).
- **Em caso de erro:**
  - Disciplina ausente, já na lixeira, timestamp inválido ou falha de persistência: rollback integral no SQLite, zero eventos publicados e exibição de erro semântico no modal (`DISCIPLINE_NOT_FOUND`, `INVALID_LIFECYCLE_TRANSITION` ou erro genérico).
  - Falha no `list()` após `trash()` já commitado: fecha o modal, limpa eventual rascunho `discipline:rename:<id>` e exibe banner de erro de recarga na página.

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Domínio: [Discipline.ts](../../../app/src/domain/knowledge/Discipline.ts), [lifecycle-state.ts](../../../app/src/domain/knowledge/lifecycle-state.ts), [trash-batch-id.ts](../../../app/src/domain/knowledge/trash-batch-id.ts)
  - Aplicação: [trash-discipline.ts](../../../app/src/application/knowledge/trash-discipline.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store: [TrashDisciplineModal.tsx](../../../app/src/presentation/components/TrashDisciplineModal.tsx), [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx), [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts)
- **Divergências / Pendências:**
  1. **Validação de `trashedAt` ISO-8601 (TS e Rust):** `createTrashedState` e `discipline_store::trash_discipline` validam apenas string não vazia, aceitando valores não parseáveis como data ISO-8601.
  2. **Limpeza de rascunho órfão na UI:** mover uma disciplina para a lixeira não remove eventual rascunho salvo em `discipline:rename:<id>`.
  3. **Resiliência pós-commit na UI:** em `disciplines-store.ts`, falha no `list()` após `trash()` commitado mantém o `TrashDisciplineModal` aberto com `bannerError` em vez de fechar o modal, limpar o rascunho e exibir banner de recarga na página.
  4. **Lacunas de testes:** faltam testes dedicados para rollback/ordem pós-commit em `trashDiscipline`, rejeição de item já `trashed` em aplicação/Rust, rotação de metadados de sync no `trash_discipline` (Rust), coexistência de nomes iguais na lixeira e resiliência de `list()` pós-commit na UI.

## 6. Casos de Teste

### Positivos
- [x] **TP-01:** Mover disciplina ativa para a lixeira → persiste `status: "trashed"`, `trashedAt` e `trashBatchId`, emite `discipline.trashed`, remove da lista ativa e atualiza `selectedId` na UI.
- [x] **TP-02:** Reuso de nome após envio à lixeira (`K-04`) → criar nova disciplina ativa com o mesmo nome *case-insensitive* de uma disciplina `trashed` é permitido.
- [ ] **TP-03:** Coexistência na lixeira com mesmo nome → mover disciplina ativa cujo nome já existe em outra disciplina `trashed` (ID distinto) é permitido, com `trashBatchId` e `trashedAt` próprios.
- [ ] **TP-04:** Limpeza de rascunho órfão → mover para a lixeira uma disciplina que tinha rascunho salvo em `discipline:rename:<id>` remove esse rascunho após commit.

### Negativos
- [x] **TN-01:** `disciplineId` vazio ou inexistente → erro `INVALID_IDENTIFIER` / `DISCIPLINE_NOT_FOUND`.
- [ ] **TN-02:** Tentar mover para a lixeira uma disciplina cujo mesmo `disciplineId` já está em `trashed` → erro `INVALID_LIFECYCLE_TRANSITION`, preservando `trashedAt` e `trashBatchId` originais, sem escrita e sem evento (domínio `[x]`; aplicação e Rust `[ ]`).
- [ ] **TN-03:** `trashedAt` vazio, só espaços ou fora de formato ISO-8601 válido → erro `INVALID_TRASH_TIMESTAMP` em domínio (vazio `[x]`, formato inválido `[ ]`) e Rust (`[ ]`).
- [x] **TN-04:** `TrashBatchId` vazio ou só espaços → erro `INVALID_IDENTIFIER`.

### Violações
- [ ] **TV-01:** Falha no `save` / transação durante `trashDiscipline` → rollback integral sem escrita parcial e zero eventos publicados; no sucesso, publicação de `discipline.trashed` estritamente pós-`commit()`.
- [ ] **TV-02:** Rotação de metadados de sync (`RN-21`) no `trash_discipline` em Rust → `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision`, recalcula `sync_content_hash` e atualiza `updated_at`.
- [ ] **TV-03:** *Double-submit* rápido no `TrashDisciplineModal` enquanto `isSubmitting` é verdadeiro → segunda confirmação ignorada e fechamento por `Escape`/backdrop bloqueado durante envio.
- [ ] **TV-04:** Falha no `list()` após `trash()` já commitado → modal fecha, rascunho `discipline:rename:<id>` é limpo e banner de erro de recarga é exibido na página.

## 7. Critérios de Aceitação
- [x] **Domínio puro:** `Discipline.moveToTrash(batchId, trashedAt)` exige estado `active`, valida `TrashBatchId` e `trashedAt`, transiciona para `trashed` e acumula `discipline.trashed` sem dependências de framework/I/O
- [x] **Aplicação e atomicidade:** `trashDiscipline` gera `TrashBatchId` e `trashedAt` via portas (`IdGenerator`/`Clock`), persiste via `TransactionRunner` e publica `discipline.trashed` pós-`commit()`
- [x] **Persistência SQLite e IPC:** `trash_discipline` em Rust executa em transação `IMMEDIATE`, exige estado `active`, rotaciona metadados de sync (`RN-21`), libera o nome entre ativas e retorna erro tipado sem `panic!` em testes com arquivo SQLite temporário real
- [x] **Modal de confirmação e i18n:** `TrashDisciplineModal` exibe nome da disciplina, aviso de retenção de 30 dias, callout informando que questões vinculadas não são apagadas, bloqueio durante envio e textos 100% em PT-BR
- [ ] **Validação ISO-8601 de `trashedAt` (TS e Rust):** rejeitar timestamps não parseáveis como ISO-8601 válido com `INVALID_TRASH_TIMESTAMP`
- [ ] **Limpeza de rascunho órfão:** remover `discipline:rename:<id>` do `localStorage` ao confirmar envio à lixeira
- [ ] **Resiliência pós-commit na UI:** falha no `list()` após `trash()` fecha o modal, limpa eventual rascunho e exibe banner de erro de recarga na página
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Mover para a Lixeira

## 8. Decisões da Entrevista
- **Q1 (Disciplina já na lixeira):** Como responder ao tentar mover para a lixeira um `disciplineId` que já está em `trashed`? → **Decisão:** Manter o erro estrito `INVALID_LIFECYCLE_TRANSITION` (preservando `trashedAt` e `trashBatchId` originais sem escrita). A checagem é estritamente por `disciplineId` — disciplinas distintas com o mesmo nome podem coexistir na lixeira.
- **Q2 (Timestamp ISO-8601 e rascunho órfão):** Validar formato ISO-8601 de `trashedAt` e limpar eventual rascunho `discipline:rename:<id>` ao mover para a lixeira? → **Decisão:** Adotar ambos: validar `trashedAt` como ISO-8601 parseável em TS e Rust e remover `discipline:rename:<id>` após o commit.
- **Q3 (Resiliência pós-commit e feedback na UI):** Como tratar falha no `list()` pós-commit e exibir feedback após mover? → **Decisão:** Herdar a resiliência pós-commit de `criar.md`/`renomear.md` (fechar o modal, limpar o rascunho e exibir banner de recarga na página) e manter a UI enxuta sem toast/"Desfazer" agora.
