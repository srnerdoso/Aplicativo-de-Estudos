---
title: Disciplinas — Restaurar
mode: recall
status: approved
updated_at: 2026-12-27
---

# Disciplinas — Restaurar

## 1. Resumo (Memória)
- **Objetivo:** Restaurar uma disciplina da lixeira para o estado `active` (`RF-140`, `D-06`), restaurando atomicamente todos os membros do mesmo `TrashBatchId` (`K-06`), preservando a unicidade *case-insensitive* entre disciplinas ativas (`K-04`), reativando a classificação efetiva de questões vinculadas (`Q-09`), rotacionando metadados de sync (`RN-21`) e publicando `discipline.restored` pós-`commit()`.
- **Fora de escopo:** Cascata para Assuntos e Subassuntos (ainda não implementados; `TrashBatchId` já prepara `K-06`), auto-renomeação automática em conflito de nome, exclusão definitiva (`RF-139`) e resolução de conflitos multi-dispositivo (`BC-08`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `disciplineId` | `string` | Sim | Identificador único (UUID) não vazio após `trim` (`DisciplineId`). Identifica a disciplina estritamente por ID. |

- **Pré-condições:** A disciplina identificada por `disciplineId` deve existir, estar em `trashed` com `trashBatchId` válido, e nenhum membro do lote pode colidir (intra-lote ou com disciplina ativa) em nome normalizado (`K-04`).

## 3. Processamento
- Validar `DisciplineId` e abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Buscar a disciplina alvo por `disciplineId`; se ausente, falhar com `DISCIPLINE_NOT_FOUND`.
- Validar que o estado atual é `trashed`; se estiver `active`, falhar com `DISCIPLINE_NOT_TRASHED` (no domínio, `INVALID_LIFECYCLE_TRANSITION`).
- Carregar todos os membros `trashed` do mesmo `TrashBatchId` (`K-06`, `D-06`).
- Validar unicidade *case-insensitive* com normalização Unicode `NFC` (`K-04`) tanto intra-lote quanto contra disciplinas ativas existentes antes de confirmar; qualquer conflito aborta o lote inteiro com `DUPLICATE_DISCIPLINE_NAME`.
- Executar `discipline.restore()` em cada membro (limpando `trashedAt` e `trashBatchId` e acumulando `discipline.restored`) e persistir em `disciplines` (`RN-21`), rotacionando `sync_base_revision` para a revisão anterior, gerando nova `sync_revision`, recalculando `sync_content_hash` e atualizando `updated_at`.
- Somente após o `commit()`, publicar todos os eventos `discipline.restored` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** A aplicação retorna `DisciplineDto` da disciplina alvo com `status: "active"`, `trashedAt: null` e `trashBatchId: null` (em Rust, `Vec<DisciplineRecord>` do lote restaurado). Na UI, a restauração ocorre direto pelo botão **Restaurar** (sem modal de confirmação), permanece na aba `Lixeira` (recarregando a lista e selecionando o próximo item disponível) e exibe feedback discreto de sucesso com atalho **"Ver em Ativas"** que alterna para a aba `Ativas` selecionando a disciplina restaurada.
- **Efeitos colaterais:** Registros atualizados em `disciplines` com metadados de sync rotacionados e eventos `discipline.restored` emitidos pós-commit. Associações de questões vinculadas voltam a valer na classificação efetiva (`Q-09`).
- **Em caso de erro:**
  - Disciplina ausente, já ativa, conflito de nome (com ativa ou intra-lote) ou falha de persistência: rollback integral no SQLite (tudo ou nada no lote), zero eventos publicados e exibição de `ErrorBanner` semântico na página.
  - Falha no `list()` após `restore()` já commitado: permanecer na aba `Lixeira` e exibir banner de erro de recarga na página.

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Domínio: [Discipline.ts](../../../app/src/domain/knowledge/Discipline.ts), [lifecycle-state.ts](../../../app/src/domain/knowledge/lifecycle-state.ts), [knowledge-hierarchy-policy.ts](../../../app/src/domain/knowledge/knowledge-hierarchy-policy.ts)
  - Aplicação: [restore-discipline.ts](../../../app/src/application/knowledge/restore-discipline.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store: [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx), [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts)
- **Divergências / Pendências:**
  1. **Feedback discreto com atalho "Ver em Ativas":** a UI hoje recarrega a aba `Lixeira` sem exibir confirmação visual nem atalho para navegar até a disciplina restaurada em `Ativas`.
  2. **Resiliência pós-commit na UI:** falha no `list()` após `restore()` commitado hoje cai no `catch` genérico retornando `false` sem distinguir erro de recarga.
  3. **Paridade Unicode `NFC` no Rust (herdado de `criar.md`):** `normalize_name` em `discipline_store.rs` não aplica `NFC`, podendo divergir em conflitos `NFC` vs. `NFD` ao restaurar.
  4. **Lacunas de testes:** faltam testes para duplicidade intra-lote (TS e Rust), rollback de lote com conflito no Rust, rejeição de disciplina ausente/já ativa no Rust, rotação de metadados de sync (`RN-21`) no `restore_discipline` em Rust, *double-submit* no botão **Restaurar** e falha de `list()` pós-commit na UI.

## 6. Casos de Teste

### Positivos
- [x] **TP-01:** Restaurar disciplina única na lixeira (sem conflito) → volta para `active` com `trashedAt: null` e `trashBatchId: null` e emite `discipline.restored` pós-`commit()`.
- [x] **TP-02:** Restaurar lote com múltiplos membros no mesmo `TrashBatchId` (`K-06`) → restaura todos atomicamente e emite `discipline.restored` para cada membro pós-`commit()`, sem alterar itens de outros lotes.
- [x] **TP-03:** Fluxo de UI ao restaurar → clique direto em **Restaurar** (sem modal) mantém o usuário na aba `Lixeira` (recarregando a lista e selecionando o próximo item) e exibe feedback discreto com atalho **"Ver em Ativas"** que navega para `Ativas` selecionando a disciplina restaurada.

### Negativos
- [x] **TN-01:** `disciplineId` vazio ou inexistente → erro `INVALID_IDENTIFIER` / `DISCIPLINE_NOT_FOUND` (aplicação `[x]`; Rust `[x]`).
- [x] **TN-02:** Tentar restaurar disciplina que já está em `active` → erro `DISCIPLINE_NOT_TRASHED` (aplicação/UI `[x]`; Rust `[x]`; domínio `INVALID_LIFECYCLE_TRANSITION` `[x]`).
- [x] **TN-03:** Conflito de nome *case-insensitive*, acento ou `NFC` vs. `NFD` com disciplina ativa existente (`K-04`) → erro `DUPLICATE_DISCIPLINE_NAME` com rollback integral do lote e zero eventos publicados (TS/Rust sem `NFC` `[x]`; paridade `NFC` e rollback de lote no Rust `[x]`).
- [x] **TN-04:** Conflito de nome duplicado *intra-lote* (dois membros no mesmo `TrashBatchId` com mesmo nome normalizado) → erro `DUPLICATE_DISCIPLINE_NAME` com rollback integral e zero eventos publicados (TS e Rust `[x]`).

### Violações
- [x] **TV-01:** Falha de persistência durante restauração de lote em `restoreDiscipline` → rollback integral sem restauração parcial e zero eventos publicados; no sucesso, publicação de `discipline.restored` estritamente pós-`commit()`.
- [x] **TV-02:** Rotação de metadados de sync (`RN-21`) no `restore_discipline` em Rust → `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision`, recalcula `sync_content_hash` e atualiza `updated_at`.
- [x] **TV-03:** *Double-submit* rápido no botão **Restaurar** enquanto `isSubmitting` é verdadeiro → segundo clique bloqueado sem chamadas duplicadas.
- [x] **TV-04:** Falha no `list()` após `restore()` já commitado → permanece na aba `Lixeira` e banner de erro de recarga é exibido na página.

## 7. Critérios de Aceitação
- [x] **Domínio puro:** `Discipline.restore()` exige estado `trashed`, limpa `trashedAt` e `trashBatchId`, transiciona para `active` e acumula `discipline.restored` sem dependências de framework/I/O
- [x] **Aplicação e atomicidade de lote:** `restoreDiscipline` carrega membros do mesmo `TrashBatchId`, valida conflitos de nome ativo e intra-lote antes da escrita, executa via `TransactionRunner` e publica `discipline.restored` pós-`commit()`
- [x] **Persistência SQLite e IPC:** `restore_discipline` em Rust executa em transação `IMMEDIATE`, restaura o lote validando conflitos de nome ativo, rotaciona metadados de sync (`RN-21`) e retorna erro tipado sem `panic!` em testes com arquivo SQLite temporário real
- [x] **Ação direta e i18n na UI:** botão **Restaurar** no inspetor da lixeira dispara restauração sem modal de confirmação, bloqueia durante envio (`isSubmitting`), exibe erros semânticos no banner e mantém textos 100% em PT-BR
- [x] **Feedback discreto e atalho na UI:** após `restore()` concluir, permanecer na aba `Lixeira`, recarregar a lista e exibir aviso discreto com atalho **"Ver em Ativas"** que alterna para a aba `Ativas` selecionando a disciplina restaurada
- [x] **Resiliência pós-commit na UI:** em falha de `list()` após `restore()` commitado, permanecer na aba `Lixeira` e exibir banner de erro de recarga na página
- [x] **Paridade Unicode `NFC` no Rust:** `normalize_name` em `discipline_store.rs` aplicar normalização `NFC` para detectar conflitos equivalentes ao restaurar
- [x] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [x] Sem alterações fora do escopo da operação Restaurar

## 8. Decisões da Entrevista
- **Q1 (Conflito de nome ao restaurar):** Quando a disciplina ou algum membro do lote colide com o nome de uma disciplina ativa (`K-04`), bloquear ou auto-renomear? → **Decisão:** Manter bloqueio estrito com rollback integral do lote e erro `DUPLICATE_DISCIPLINE_NAME` (o usuário resolve o conflito antes de restaurar).
- **Q2 (UX pós-restauração):** Como a UI deve se comportar ao clicar em **Restaurar** na aba `Lixeira`? → **Decisão:** Restaurar direto sem modal de confirmação, permanecer na aba `Lixeira` (evitando atrito em restaurações sequenciais) e exibir feedback discreto com atalho **"Ver em Ativas"** que abre a disciplina restaurada em `Ativas`.
- **Q3 (Resiliência pós-commit e cobertura de testes):** Como tratar falha no `list()` após `restore()` commitado e quais pendências técnicas entram agora? → **Decisão:** Permanecer na aba `Lixeira` exibindo banner de recarga em caso de falha no `list()` pós-commit, e cobrir na spec todas as lacunas de testes (duplicidade intra-lote, rollback/sync/erros no Rust, paridade `NFC` e *double-submit* na UI).
