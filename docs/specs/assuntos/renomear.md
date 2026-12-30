---
title: Assuntos — Renomear
mode: new
status: approved
updated_at: 2026-12-30
---

# Assuntos — Renomear

## 1. Resumo (Memória)
- **Objetivo:** Renomear um assunto ativo existente (`RF-02`, `UC-02`, `D-02`), garantindo nome sanitizado e único *case-insensitive* entre outros assuntos ativos da **mesma disciplina** (`K-04`), preservando o vínculo imutável com a disciplina pai (`K-07`), com persistência transacional, rotação de metadados de sync (`RN-21`) e publicação do evento `subject.renamed` pós-`commit()`.
- **Fora de escopo:** Renomear assuntos na lixeira, mover assunto para outra disciplina (`K-07`), renomeação em lote, campos extras além do nome, unicidade *accent-insensitive* (`Álgebra` × `Algebra`), e resolução de conflitos concorrentes multi-dispositivo (`BC-08` Sync).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `subjectId` | `string` | Sim | Identificador não vazio após `trim` (`SubjectId`). |
| `name` | `string` | Sim | Não vazio após `trim` (`K-01`); normalizado em Unicode `NFC`; espaços internos múltiplos colapsados para espaço simples; proibido caracteres invisíveis (*zero-width* / `Cf`, `\u2800`) e de controle (`\n`, `\t`, etc.) — validados antes do `trim`; máximo de **120 code points** após sanitização. |

- **Pré-condições:** O assunto identificado por `subjectId` deve existir em estado `active`, e sua disciplina pai (`disciplineId`) também deve existir em estado `active`.

## 3. Processamento
- Sanitizar e validar `SubjectId` e `NodeName` (`K-01`, limite de 120 code points, `NFC`, colapso de espaços internos e bloqueio de caracteres invisíveis/controle antes do `trim`).
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Buscar o assunto por `subjectId`; se ausente, falhar com `SUBJECT_NOT_FOUND`.
- Validar que o assunto está em estado `active`; se estiver em `trashed`, falhar com `SUBJECT_NOT_ACTIVE` (esta checagem **precede** o *no-op*).
- Buscar a disciplina pai por `subject.disciplineId` e validar via `KnowledgeHierarchyPolicy` que existe e está `active`; se ausente, falhar com `DISCIPLINE_NOT_FOUND`; se `trashed`, falhar com `DISCIPLINE_NOT_ACTIVE` (código unificado entre specs de Assuntos).
- **No-op (mesmo nome exato):** se o novo nome sanitizado (`NFC`) for exatamente igual ao nome atual (`previousName === newName`), retornar o `SubjectDto` atual inalterado **sem** chamar `subjectRepository.save`/`saveKnowledgeBatch`, sem gravar no banco, sem rotacionar `sync_revision`/`updated_at` e sem emitir `subject.renamed` (alteração apenas de caixa, ex.: `Álgebra` → `álgebra`, **é** mudança real e segue normalmente).
- Verificar unicidade *case-insensitive* (`NFC` + *lowercase*, preservando acentos) entre assuntos `active` da **mesma** `disciplineId`, excluindo o próprio `subjectId` (`K-04`), na aplicação, na transação em Rust e na persistência *in-memory*.
- Executar `subject.rename(newName)` (preservando `disciplineId` inalterado — `K-07` — e acumulando `subject.renamed` com payload `{ type: "subject.renamed", subjectId, disciplineId, previousName, newName }`).
- **Fronteira de persistência:** o caso de uso TS persiste via `TransactionRunner` → `saveKnowledgeBatch` (mesmo padrão real de Disciplinas, com paridade de validação em `getSubjectById`, `existsActiveSubjectName` e `saveKnowledgeBatch` no cliente IPC *in-memory*); o comando Rust `rename_subject` (quando invocado diretamente) aplica as mesmas validações e `save_knowledge_batch` nunca sobrescreve `discipline_id` em `ON CONFLICT(id) DO UPDATE`. Ambos rotacionam `sync_base_revision` para a revisão anterior, geram nova `sync_revision`, recalculam `sync_content_hash` e atualizam `updated_at` (`RN-21`).
- Somente após o `commit()`, publicar `subject.renamed` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `SubjectDto` atualizado (`id`, `disciplineId`, `name`, `status`, `trashedAt`, `trashBatchId`).
  - Botão **Renomear** exibido exclusivamente no inspetor à direita quando um assunto **ativo** está selecionado (ausente na árvore à esquerda e em assuntos `trashed`).
  - Modal abre pré-preenchido com o nome atual e a disciplina pai fixa (somente leitura), usa rascunho isolado (`subject:rename:<id>`) e mantém *"Salvar alterações"* desabilitado quando o campo estiver vazio ou sem mudança após sanitização (sem mascarar caracteres de controle como `\t` em `isRenameNoOp`).
  - Ao salvar com sucesso, recarrega em conjunto `listDisciplines` + `listSubjects` (`assuntos/listar.md`), reordena a árvore em PT-BR, mantém o assunto selecionado (com a disciplina pai expandida), limpa o rascunho no `localStorage` e fecha o modal.
- **Efeitos colaterais:** Registro atualizado em `subjects` com metadados de sync rotacionados e evento `subject.renamed` emitido pós-`commit()` (zero efeitos colaterais em *no-op*).
- **Em caso de erro:**
  - Todas as mensagens de erro na UI devem usar copy PT-BR contextualizada para **Assunto** (sem vazar texto de "disciplina" de `pt-br.ts`).
  - Validação ou duplicidade na mesma disciplina: rejeita com erro semântico exato (`EMPTY_NODE_NAME`, `NODE_NAME_TOO_LONG`, `INVALID_NODE_NAME` ou `DUPLICATE_SUBJECT_NAME`), exibe erro inline no campo, mantém o modal aberto e preserva o rascunho.
  - Erros pré-commit (`SUBJECT_NOT_FOUND`, `SUBJECT_NOT_ACTIVE`, `DISCIPLINE_NOT_FOUND`, `DISCIPLINE_NOT_ACTIVE`, `STORAGE_ERROR`): rollback integral no SQLite, zero eventos publicados e exibição de `ErrorBanner` dentro do modal, mantendo-o aberto e preservando o rascunho.
  - Falha no recarregamento conjunto (`listDisciplines` ou `listSubjects`) após `rename()` já commitado: fecha o modal, limpa `subject:rename:<id>` no `localStorage`, limpa `fieldError`, zera `isSubmitting` e exibe banner de erro de recarga na página.

## 5. Casos de Teste

### Positivos
- [ ] **TP-01:** Renomear assunto ativo com entrada não sanitizada (bordas + espaços múltiplos + `NFD`) e pai inicialmente colapsado → persiste nome sanitizado (`NFC`), comprova ordem `commit` → `publish` com payload completo de `subject.renamed`, reordena em PT-BR na árvore, expande o pai, mantém selecionado e exibe disciplina pai fixa no modal (sem botão **Renomear** na árvore ou em `trashed`).
- [ ] **TP-02:** Alteração apenas de caixa no próprio assunto (`"Álgebra"` → `"álgebra"`) → botão *"Salvar alterações"* fica habilitado na UI (`isRenameNoOp === false`), persiste sem colisão, rotaciona `sync_base_revision`/`sync_revision` e emite `subject.renamed`.
- [ ] **TP-03:** Renomear assunto ativo para o mesmo nome de (a) outro assunto `active` em **outra** disciplina ou (b) outro assunto `trashed` na **mesma** disciplina, incluindo execução em **SQLite real (Rust)** → ambos permitidos (`K-04` vale apenas entre ativos da mesma disciplina).
- [ ] **TP-04:** *No-op* com mesmo nome após sanitização (`"Cálculo I"` → `"  Cálculo   I  "` e `NFD` `"Ca\u0301lculo I"`) → retorna `SubjectDto` inalterado, `0` chamadas em `subjectRepository.save`/`saveKnowledgeBatch`, snapshot SQLite pré/pós comprova metadados de sync e `updated_at` intactos, `0` eventos e botão *"Salvar alterações"* desabilitado na UI.
- [ ] **TP-05:** Rascunho isolado (`subject:rename:<id>`) → fechar via `Cancelar`/`Esc`/backdrop preserva rascunho; *Descartar rascunho* limpa; abrir/salvar assunto B não apaga rascunho pendente de A; salvar A limpa apenas `subject:rename:<A>`.

### Negativos
- [ ] **TN-01:** Nome vazio (`""`) ou somente espaços (`"   "`) → rejeitado exatamente com `EMPTY_NODE_NAME` em domínio, aplicação, store e Rust (com copy PT-BR de Assunto); na UI o botão *"Salvar alterações"* permanece desabilitado impedindo submissão vazia.
- [ ] **TN-02:** Colisão *case-insensitive* na **mesma** disciplina: ASCII (`"Algebra"` × `"algebra"`), `NFC` × `NFD` (`"Álgebra"` × `"A\u0301lgebra"`) e **acentuado com caixa distinta** (`"Álgebra"` × `"ÁLGEBRA"`) em TS, Rust (SQLite real) e *in-memory* → rejeitado exatamente com `DUPLICATE_SUBJECT_NAME`, estado/sync intactos, `0` eventos, modal aberto e rascunho preservado.
- [ ] **TN-03:** Caracteres invisíveis (`\u200B`, `\u2800`) e controle (`\n`, `\t`, `"   \t  "` antes do `trim`) → `INVALID_NODE_NAME` em TS e Rust (e `isRenameNoOp` não mascara `\t` como espaço); fronteira exata `120` vs `121` code points (incluindo `NFD` `"e\u0301".repeat(120)` válido vs `121` → `NODE_NAME_TOO_LONG`); espaços internos colidindo após colapso → `DUPLICATE_SUBJECT_NAME`.
- [ ] **TN-04:** `subjectId` vazio/espaços (`INVALID_IDENTIFIER`), `subjectId` inexistente em banco populado (`SUBJECT_NOT_FOUND`), `subjectId` com espaços nas bordas (`"  sub-1  "` → `trim` válido) e disciplina pai ausente (`DISCIPLINE_NOT_FOUND`) em TS, Rust e *in-memory* → códigos exatos e `0` eventos.
- [ ] **TN-05:** Fixtures não mascaradas: (a) assunto `trashed` + pai `active` (inclusive tentativa de *no-op*) → `SUBJECT_NOT_ACTIVE`; (b) assunto `active` + pai `trashed` → `DISCIPLINE_NOT_ACTIVE` via `KnowledgeHierarchyPolicy`, aplicação, Rust e *in-memory*.

### Violações
- [ ] **TV-01:** Falha no `commit` (`saveKnowledgeBatch`) pós-staging e rollback real no SQLite → nome e `sync_revision` originais preservados, `clearStaged()` executado e `0` chamadas em `eventBus.publishAll`.
- [ ] **TV-02:** *Double-submit* rápido na store e UI usando promise *deferred* controlada mantendo `isSubmitting === true` → 2ª submissão ignorada retornando `false` (1 única chamada de renomeação) e `isSubmitting` volta a `false` ao concluir.
- [ ] **TV-03:** Falha parcial ou total no recarregamento conjunto (`listDisciplines` ou `listSubjects`) após `rename()` já commitado → modal fecha, `subject:rename:<id>` removido do `localStorage`, `fieldError === null`, `isSubmitting === false`, `1` única chamada de `rename` e banner de erro de recarga exibido na página.
- [ ] **TV-04:** Rotação de metadados de sync (`RN-21`) e imutabilidade de `discipline_id` (`K-07`) em SQLite real com `updated_at` inicial antigo fixo → 2 renomeações consecutivas comprovam `NULL → rev1 → rev2`, recálculo de `sync_content_hash`, avanço de `updated_at` e `discipline_id` rigorosamente inalterado tanto em `rename_subject` quanto em `save_knowledge_batch` (`ON CONFLICT DO UPDATE`).

## 6. Critérios de Aceitação
- [ ] **Domínio puro:** `Subject.rename(name)` exige estado `active`, valida `NodeName`, preserva `disciplineId` (`K-07`), trata *no-op* sem evento e acumula `subject.renamed` com payload completo; `KnowledgeHierarchyPolicy` valida disciplina pai ativa e unicidade `K-04` sem I/O.
- [ ] **Aplicação e atomicidade:** valida assunto ativo, disciplina pai ativa (`DISCIPLINE_NOT_ACTIVE`) e unicidade *case-insensitive* (`NFC`) na mesma disciplina excluindo o próprio `subjectId`, persiste via `TransactionRunner` → `saveKnowledgeBatch` e publica `subject.renamed` somente pós-`commit()`.
- [ ] **Persistência SQLite, IPC e paridade *in-memory*:** `rename_subject` e `save_knowledge_batch` em Rust (`TransactionBehavior::Immediate`) validam ID/nome/estado ativo/unicidade Unicode `NFC`, nunca sobrescrevem `discipline_id`, rotacionam `sync_base_revision` → `sync_revision` sem `panic!`, com paridade no cliente *in-memory*.
- [ ] **UI, i18n e rascunho isolado:** botão **Renomear** exclusivo no inspetor à direita para assunto ativo, modal com disciplina pai fixa, rascunho `subject:rename:<id>`, botão *"Salvar alterações"* desabilitado sem mudança, erros pré-commit em `ErrorBanner` no modal, resiliência pós-commit no reload conjunto e copy 100% PT-BR contextualizada para Assunto.
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados à prova de falso positivo (sem citar IDs da spec no código ou nos testes).
- [ ] Sem alterações fora do escopo da operação Renomear Assunto.

## 7. Decisões da Entrevista
- **Q1 (Acesso à renomeação na UI):** Botão **Renomear** exibido exclusivamente no inspetor à direita quando um assunto ativo está selecionado, mantendo o mesmo padrão de Disciplinas e a árvore à esquerda limpa.
- **Q2 (Unificação de código de erro e copy PT-BR):** Unificado o código de disciplina pai inativa como `DISCIPLINE_NOT_ACTIVE` (reaproveitando `KnowledgeErrorCode` existente) com copy PT-BR contextualizada para Assunto na UI.
- **Q3 (Regras herdadas):** Herdadas as regras de `disciplinas/renomear.md`, `assuntos/criar.md` e `assuntos/listar.md` (120 code points, `NFC`, colapso de espaços, bloqueio de invisíveis/`\u2800`/controle, *no-op* sem escrita, rascunho isolado `subject:rename:<id>` e reload conjunto pós-commit).
