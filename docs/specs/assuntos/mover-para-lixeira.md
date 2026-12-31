---
title: Assuntos — Mover para a Lixeira
mode: new
status: approved
updated_at: 2026-12-30
---

# Assuntos — Mover para a Lixeira

## 1. Resumo (Memória)
- **Objetivo:** Mover um assunto ativo (`Subject`) para a lixeira (*soft delete*, retenção padrão de 30 dias — `RF-02`, `RF-138`, `RN-17`, `UC-02`, `D-02`, `D-06`), associando `trashedAt` e um `TrashBatchId` único da operação (`K-05`), liberando o nome para novos assuntos ativos na mesma disciplina (`K-04`), preservando o vínculo imutável com a disciplina pai (`K-07`), rotacionando metadados de sync (`RN-21`) e publicando `subject.trashed` pós-`commit()`.
- **Fora de escopo:** Cascata para Subassuntos (ainda não implementados; o `TrashBatchId` já prepara `K-05`), exclusão definitiva (`RF-139`), restauração (`RF-140`, coberta em `assuntos/restaurar.md`), remoção de questões vinculadas (`D-06`), toast de "Desfazer" na UI e resolução de conflitos multi-dispositivo (`BC-08`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `subjectId` | `string` | Sim | Identificador único (UUID) não vazio após `trim` (`SubjectId`). Identifica o assunto estritamente por ID, nunca por nome. |
| `batchId` *(infra/Rust)* | `string` | Não | Quando informado via IPC, não vazio após `trim` (`TrashBatchId`); na aplicação é gerado via `IdGenerator` (fallback UUID no Rust). |
| `trashedAt` *(infra/Rust)* | `string` | Não | Timestamp ISO-8601 válido e parseável com timezone explícito obrigatório (`Z` ou `±HH:MM`, sem sufixo `[UTC]` nem data/hora inválida); na aplicação é obtido via `Clock` (fallback `now_iso()` no Rust). |

- **Pré-condições:** O assunto identificado por `subjectId` deve existir em estado `active` e sua disciplina pai (`disciplineId`) deve existir e estar em estado `active`.

## 3. Processamento
- Validar `SubjectId` (aplicando `trim`), gerar `TrashBatchId` (`IdGenerator`) e obter `trashedAt` em formato ISO-8601 válido com timezone explícito (`Clock`).
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Buscar o assunto por `subjectId`; se ausente, falhar com `SUBJECT_NOT_FOUND` (registrado em `APPLICATION_ERROR_CODES` / `error.rs`).
- Validar que o estado atual do assunto é `active`; se esse mesmo `subjectId` já estiver em `trashed`, falhar com `INVALID_LIFECYCLE_TRANSITION` sem alterar `trashedAt` nem `trashBatchId` (na implementação, generalizar a mensagem interna `"discipline"` em `lifecycle-state.ts` para `"node"`).
- Buscar a disciplina pai por `subject.disciplineId` e validar via `KnowledgeHierarchyPolicy` que ela existe (`DISCIPLINE_NOT_FOUND`) e está `active` (`DISCIPLINE_NOT_ACTIVE`) — evitando mutação inconsistente em corrida/IPC direto ou estado pré-cascata `K-05`.
- Executar `subject.moveToTrash(batchId, trashedAt)` (acumula `subject.trashed`) preservando `disciplineId` inalterado (`K-07`).
- **Fronteira de persistência:**
  - Na aplicação TS, o caso de uso persiste via `TransactionRunner` → `saveKnowledgeBatch` (em Rust, `save_knowledge_batch` com `BEGIN IMMEDIATE` e `ON CONFLICT(id) DO UPDATE` que nunca sobrescreve `discipline_id`, rotacionando `sync_base_revision` para a revisão anterior, gerando nova `sync_revision`, recalculando `sync_content_hash` e atualizando `updated_at`, validando `trashedAt` ISO-8601 com timezone e `trashBatchId` não vazio quando `lifecycle_status = 'trashed'`).
  - No comando Rust `trash_subject` (`TransactionBehavior::Immediate`), aplicar a mesma validação (`subjectId`, `batchId`, `trashedAt` ISO-8601 com timezone, assunto existente e `active`, disciplina pai existente e `active`), rotação de metadados de sync (`RN-21`) e preservação de `discipline_id` (`K-07`).
  - No adaptador *in-memory* (`createInMemoryDisciplineIpcClient`), manter paridade de validação em `saveKnowledgeBatch` (incluindo rollback integral em erro de lote) e no fluxo `trashSubject` rodando sobre ele.
- Coexistência na lixeira: assuntos com nomes iguais e `subjectId` distintos (na mesma disciplina ou em disciplinas diferentes) podem coexistir em `trashed`, cada um com seu próprio `trashedAt` e `trashBatchId`; o nome fica liberado entre assuntos ativos da mesma disciplina (`K-04`).
- Somente após o `commit()`, publicar `{ type: "subject.trashed", subjectId, disciplineId, batchId, trashedAt }` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `SubjectDto` com `{ id, disciplineId, name, status: "trashed", trashedAt, trashBatchId }`. Na UI:
  - O botão **Mover para lixeira** aparece exclusivamente no painel direito (inspetor) quando um assunto `active` está selecionado (ausente na árvore e em assuntos `trashed`).
  - O modal de confirmação `TrashSubjectModal` (título **Mover para a lixeira**, padrão visual Figma `14:3585`, alinhado ao `TrashDisciplineModal`) exibe o nome do assunto, aviso de retenção de 30 dias e callout informando que questões vinculadas não são apagadas — com copy 100% em PT-BR contextualizada para **Assunto** (sem vazar `"disciplina"`, sem mencionar subassuntos nesta fase e sem IDs de spec).
  - Após o commit: o modal fecha, eventual rascunho de renomeação (`subject:rename:<id>`) é removido do `localStorage`, a lista é recarregada em par (`listDisciplines` + `listSubjects`) atualizando a árvore e o contador de assuntos ativos da disciplina pai, e a seleção polimórfica é explicitamente limpa para vazia (`null`) — sobrescrevendo o fallback automático para a 1ª raiz definido em `assuntos/listar.md` — sem toast de "Desfazer".
- **Efeitos colaterais:** Registro atualizado em `subjects` com metadados de sync rotacionados, evento `subject.trashed` emitido pós-commit e rascunho `subject:rename:<id>` removido do `localStorage`. A disciplina pai não é alterada e questões vinculadas não são alteradas nem excluídas (`D-06`).
- **Em caso de erro:**
  - Assunto ausente (`SUBJECT_NOT_FOUND`), já na lixeira (`INVALID_LIFECYCLE_TRANSITION`), disciplina pai ausente/inativa (`DISCIPLINE_NOT_FOUND`, `DISCIPLINE_NOT_ACTIVE`), identificador/timestamp inválido (`INVALID_IDENTIFIER`, `INVALID_TRASH_TIMESTAMP` — mapeados para `errors.GENERIC` em `discipline-errors.ts`) ou falha de persistência: rollback integral no SQLite, zero eventos publicados, modal permanece aberto com `ErrorBanner` em PT-BR contextualizado para Assunto, rascunho `subject:rename:<id>` e seleção preservados, e `isSubmitting` retorna para `false`.
  - Falha na recarga pareada (`listDisciplines` ou `listSubjects`) após `trash()` já commitado: fecha o modal, limpa eventual rascunho `subject:rename:<id>`, limpa a seleção polimórfica para vazia (`null`), restaura `isSubmitting = false` e exibe banner de erro de recarga (`RELOAD_AFTER_MUTATION`) na página.

## 5. Casos de Teste

### Positivos
- [ ] **TP-01:** Mover assunto ativo para a lixeira em fixture não vazia (≥2 disciplinas ou disciplina com ≥2 assuntos ativos) → persiste `status: "trashed"`, `trashedAt`, `trashBatchId` e preserva `disciplineId`; emite `{ type: "subject.trashed", subjectId, disciplineId, batchId, trashedAt }` pós-commit; na UI exibe botão **Mover para lixeira** apenas no inspetor de assunto ativo, valida conteúdo do `TrashSubjectModal` (nome, 30 dias, callout de questões, sem subassuntos/IDs de spec), remove o assunto da árvore ativa, decrementa o contador da disciplina pai, preserva `expandedIds` ao sobrar irmão (`2 → 1`) e remove a seta de expandir ao zerar filhos (`1 → 0`), deixa seleção polimórfica `null` (painel direito vazio, sobrescrevendo fallback da 1ª raiz) e não exibe toast "Desfazer".
- [ ] **TP-02:** Reuso de nome após envio à lixeira (`K-04`) em domínio, aplicação e **SQLite real (Rust)** → criar novo assunto ativo na mesma disciplina com o mesmo nome em caixa distinta e variação acentuada `NFC`/`NFD` de um assunto `trashed` é permitido pelo índice único parcial `WHERE lifecycle_status = 'active'`.
- [ ] **TP-03:** Coexistência na lixeira com mesmo nome em domínio, aplicação e **SQLite real (Rust)** → mover assunto ativo cujo nome já existe em outro assunto `trashed` da mesma disciplina (`subjectId` distinto) é permitido, e ambos coexistem na listagem de lixeira preservando `trashBatchId` e `trashedAt` distintos.
- [ ] **TP-04:** Limpeza de rascunho órfão estritamente pós-commit → mover para a lixeira um assunto com rascunho salvo em `subject:rename:<id>` remove essa chave do `localStorage` após o commit, sem apagar rascunhos de outros assuntos ou disciplinas (combinado com `TN-06` provando que cancelamento e erro pré-commit preservam o rascunho).

### Negativos
- [ ] **TN-01:** `subjectId` vazio, só espaços ou inexistente em banco **populado** (incluindo busca usando o **nome** de um assunto existente como `subjectId`, provando lookup estritamente por ID) → erro `INVALID_IDENTIFIER` / `SUBJECT_NOT_FOUND`, com `0` escritas e `0` eventos; `subjectId` válido com espaços nas bordas (`"  sub-1  "`) é aceito após `trim` (domínio, aplicação, Rust `trash_subject` e fluxo sobre cliente *in-memory*).
- [ ] **TN-02:** Tentar mover para a lixeira um assunto cujo mesmo `subjectId` já está em `trashed`, enviando `batchId` e `trashedAt` **diferentes** dos originais → erro `INVALID_LIFECYCLE_TRANSITION`, preservando `trashedAt`, `trashBatchId` e snapshot completo de sync originais intactos no SQLite, com `0` escritas e `0` eventos (domínio, fluxo `trashSubject` sobre *in-memory* e Rust `trash_subject`).
- [ ] **TN-03:** `trashedAt` vazio, só espaços ou fora de ISO-8601 válido com timezone explícito (`"2026-01-01"`, `"2026-01-01T10:00:00"`, `"2026-02-30T00:00:00Z"`, `"2026-12-31T23:59:60Z"`, `"2026-01-01T00:00:00Z[UTC]"`) → erro `INVALID_TRASH_TIMESTAMP` em domínio, aplicação (`Clock` inválido), Rust (`trash_subject` e `save_knowledge_batch` com rollback integral) e cliente *in-memory*; offset válido (`-03:00`) é aceito.
- [ ] **TN-04:** `batchId` vazio ou só espaços quando informado (ou via `IdGenerator` inválido na aplicação) → erro `INVALID_IDENTIFIER` em domínio, aplicação, Rust (`trash_subject` e `save_knowledge_batch` com rollback integral) e cliente *in-memory*.
- [ ] **TN-05:** Disciplina pai ausente ou em estado `trashed` para um assunto ainda `active` (corrida / IPC direto / fixture pré-cascata) → erro `DISCIPLINE_NOT_FOUND` ou `DISCIPLINE_NOT_ACTIVE`, sem escrita e sem evento (aplicação, Rust `trash_subject` e fluxo sobre cliente *in-memory*).
- [ ] **TN-06:** Erro pré-commit e cancelamento na UI → (a) erro pré-commit mantém `TrashSubjectModal` aberto, exibe `ErrorBanner` em PT-BR contextualizado para Assunto (sem `"disciplina"`), preserva `subject:rename:<id>` e seleção, e restaura `isSubmitting = false`; (b) clicar em `Cancelar`, `Escape` ou backdrop com `isSubmitting === false` fecha o modal com `0` chamadas IPC e preserva rascunho e seleção.

### Violações
- [ ] **TV-01:** Falha no `commit` (`saveKnowledgeBatch`) pós-staging durante `trashSubject` → chama `clearStaged()`, garante rollback real no SQLite sem escrita parcial e `0` eventos publicados; no sucesso, valida ordem exata `["commit", "publish"]` e payload completo de `subject.trashed`.
- [ ] **TV-02:** Rotação de metadados de sync (`RN-21`) e imutabilidade de `discipline_id` (`K-07`) em SQLite real (Rust) tanto em `trash_subject` quanto em `save_knowledge_batch` (incluindo tentativa de alterar `discipline_id` no `ON CONFLICT(id) DO UPDATE`) com `updated_at` inicial antigo fixo → `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision` distinta, recalcula `sync_content_hash`, atualiza `updated_at`, mantém `discipline_id` idêntico e preserva o snapshot completo da linha da disciplina pai inalterado.
- [ ] **TV-03:** *Double-submit* rápido no `TrashSubjectModal` com promise *deferred* controlada enquanto `isSubmitting` é verdadeiro → segunda confirmação ignorada (`1` única chamada IPC, retorno `false` na store), fechamento por `Escape`/backdrop bloqueado durante envio, e `isSubmitting` volta para `false` ao concluir.
- [ ] **TV-04:** Falha parcial na recarga pós-commit (`listDisciplines` falha + `listSubjects` ok, e `listDisciplines` ok + `listSubjects` falha) após `trash()` já commitado → `1` única chamada de `trash`, modal desmontado, rascunho `subject:rename:<id>` limpo, seleção polimórfica `null`, `isSubmitting === false` e banner `RELOAD_AFTER_MUTATION` exibido na página.

## 6. Critérios de Aceitação
- [ ] **Domínio puro:** `Subject.moveToTrash(batchId, trashedAt)` exige estado `active`, valida `TrashBatchId` e `trashedAt` ISO-8601 com timezone explícito, preserva `disciplineId` (`K-07`), transiciona para `trashed` e acumula `{ type: "subject.trashed", subjectId, disciplineId, batchId, trashedAt }` sem dependências de framework/I/O
- [ ] **Aplicação e atomicidade:** `trashSubject` valida assunto `active` e disciplina pai existente/`active` (`KnowledgeHierarchyPolicy`), gera `TrashBatchId` e `trashedAt` via portas (`IdGenerator`/`Clock`), persiste via `TransactionRunner` → `saveKnowledgeBatch` e publica `subject.trashed` estritamente pós-`commit()`
- [ ] **Persistência SQLite e IPC:** `trash_subject` e `save_knowledge_batch` em Rust executam em transação `IMMEDIATE`, validam `subjectId`/`batchId`/`trashedAt` (ISO-8601 com timezone), exigem assunto e disciplina pai `active` em `trash_subject`, rotacionam metadados de sync (`RN-21`), preservam `discipline_id` no `ON CONFLICT DO UPDATE` (`K-07`), liberam o nome entre ativos da mesma disciplina e retornam erro tipado sem `panic!` em testes com arquivo SQLite temporário real (com paridade no cliente *in-memory*)
- [ ] **Modal de confirmação, seleção e i18n:** botão **Mover para lixeira** exclusivo no inspetor de assunto ativo; `TrashSubjectModal` exibe nome do assunto, aviso de retenção de 30 dias, callout de preservação de questões (sem mencionar subassuntos), copy 100% em PT-BR contextualizada para Assunto, bloqueio durante envio e limpeza da seleção polimórfica (`null`) após exclusão
- [ ] **Limpeza de rascunho órfão e resiliência pós-commit:** remove `subject:rename:<id>` do `localStorage` estritamente pós-commit; erro pré-commit e cancelamento preservam rascunho e seleção; falha parcial na recarga pareada pós-commit fecha o modal, limpa rascunho/seleção e exibe banner `RELOAD_AFTER_MUTATION` na página
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Mover para a Lixeira

## 7. Decisões da Entrevista
- **Q1 (Seleção após mover assunto para a lixeira):** Qual nó deve ficar selecionado no painel direito após confirmar a exclusão de um assunto? → **Decisão:** Nenhum nó fica selecionado (seleção polimórfica vazia `null`, sobrescrevendo o fallback automático para a 1ª raiz de `assuntos/listar.md`); o painel direito volta ao estado vazio até o estudante selecionar outro item ou trocar de tela.
- **Q2 (Conteúdo do `TrashSubjectModal`):** O modal deve mencionar subassuntos ou seguir o padrão enxuto do `TrashDisciplineModal`? → **Decisão:** Seguir o padrão enxuto do `TrashDisciplineModal` (nome do assunto, retenção de 30 dias e callout de que questões vinculadas não são apagadas), com copy PT-BR contextualizada para Assunto e sem mencionar subassuntos nesta fase.
