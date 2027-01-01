---
title: Subassuntos — Criar
mode: new
status: approved
updated_at: 2027-01-01
---

# Subassuntos — Criar

## 1. Resumo (Memória)
- **Objetivo:** Criar um novo subassunto (`Subtopic`) vinculado a um assunto existente e ativo (sob disciplina avó ativa) na hierarquia de conhecimento (`RF-03`, `UC-03`, `D-01`, `D-02`, `K-03`), garantindo nome sanitizado e único *case-insensitive* entre subassuntos ativos do mesmo assunto (`K-04`), persistência transacional sincronizável (`RN-21`) e publicação do evento `subtopic.created` pós-`commit()`.
- **Fora de escopo:** Criação de subassunto órfão (`D-01`), troca de assunto pai após criação (`K-07`), níveis abaixo de subassunto (nó folha), botão global `+ Novo Subassunto` no Header (mockup Figma `12:2750`), campos extras (cor, ícone, descrição, código sequencial), grafo DAG de pré-requisitos e unicidade *accent-insensitive*.

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `subjectId` | `string` | Sim | Identificador não vazio após `trim` (`SubjectId`). Deve referenciar um assunto existente em estado `active` cuja disciplina pai também exista e esteja `active` (`K-03`); vínculo imutável após criação (`K-07`). |
| `name` | `string` | Sim | Não vazio após `trim` (`K-01`); caracteres de controle (`\p{Cc}`, ex.: `\n`, `\t`, `\r`, inclusive `"  \t  "`) e invisíveis (`\p{Cf}`, `\u2800`) rejeitados **antes do `trim()`** com `INVALID_NODE_NAME`; normalizado em Unicode `NFC`; espaços internos múltiplos colapsados para espaço simples; máximo de **120 code points Unicode** após sanitização (`NODE_NAME_TOO_LONG`). |

- **Pré-condições:** O assunto pai (`subjectId`) e sua disciplina avó devem existir e estar `active` (`K-03`). Na infraestrutura, `IdGenerator` deve produzir um `SubtopicId` não vazio.

## 3. Processamento
- Sanitizar e validar `NodeName` (`K-01`: bloqueio pré-`trim()` de controle/invisíveis, `NFC`, colapso de espaços internos, limite de 120 code points) e validar `SubjectId` e `SubtopicId`.
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate` com `PRAGMA foreign_keys = ON`).
- Validar `K-03` via `KnowledgeHierarchyPolicy` (`D-02`) na camada de aplicação **e** atomicamente dentro da transação Rust, seguindo a precedência determinística: (1) assunto ausente → `SUBJECT_NOT_FOUND`; (2) disciplina avó ausente → `DISCIPLINE_NOT_FOUND`; (3) disciplina avó `trashed` → `DISCIPLINE_NOT_ACTIVE`; (4) assunto `trashed` → `SUBJECT_NOT_ACTIVE`.
- Verificar unicidade *case-insensitive* (`NFC` + *lowercase*, preservando acentos) entre subassuntos `active` do **mesmo assunto** (`K-04`) via `KnowledgeHierarchyPolicy` na aplicação e na transação Rust (com índice único parcial SQLite `idx_subtopics_active_name_unique ON subtopics (subject_id, LOWER(TRIM(name))) WHERE lifecycle_status = 'active'` como proteção adicional ASCII, além de `idx_subtopics_subject_id` e `idx_subtopics_trash_batch_id`).
- Instanciar `Subtopic.create(id, subjectId, name)` em estado `active` e acumular evento `{ type: "subtopic.created", subtopicId, subjectId, name }`.
- Persistir na tabela primária sincronizável `subtopics` (`RN-21`) com `sync_revision` (UUID), `sync_base_revision = NULL`, `sync_content_hash` e `updated_at`.
- Somente após o `commit()` da transação, publicar `subtopic.created` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `SubtopicDto` (`id`, `subjectId`, `name`, `status: "active"`, `trashedAt: null`, `trashBatchId: null`).
  - **Ponto de entrada:** Botão **Novo Subassunto** exibido exclusivamente no **painel direito (Inspetor do Assunto)** quando um assunto ativo está selecionado (referência visual Editorial Suíço: [Figma SRS v1.0](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=12-2750)).
  - **Modal:** Abre com foco inicial no campo de nome e fechamento acessível (`Escape`/backdrop); exibe contexto pai **Disciplina > Assunto** fixo (somente leitura), rascunho isolado por `subjectId` (`useFormDraft`), submit habilitado para entradas com controle/invisíveis (ex.: `"  \t  "`) para disparar erro inline, e checkbox **"Criar mais"**:
    - **Desmarcado (padrão):** limpa o rascunho, exibe feedback visual de sucesso, executa recarga tripla (`listDisciplines`, `listSubjects`, `listSubtopics`), fecha o modal e seleciona o subassunto recém-criado no painel direito (expandindo disciplina avó e assunto pai na árvore).
    - **Marcado (criação em sequência):** limpa o campo e o rascunho, exibe feedback visual de sucesso, atualiza a lista e mantém o modal aberto com foco no campo de nome para o próximo subassunto; ao fechar o modal, o último subassunto criado permanece selecionado no painel direito (expandindo disciplina avó e assunto pai na árvore).
- **Efeitos colaterais:** Novo registro na tabela `subtopics` (`RN-21`), evento `subtopic.created` emitido pós-commit e limpeza da chave do rascunho no `localStorage`.
- **Em caso de erro:**
  - **Erros de Domínio (`KnowledgeDomainError`):** `INVALID_IDENTIFIER`, `EMPTY_NODE_NAME`, `INVALID_NODE_NAME`, `NODE_NAME_TOO_LONG`, `DUPLICATE_SUBTOPIC_NAME`, `SUBJECT_NOT_ACTIVE`, `DISCIPLINE_NOT_ACTIVE`.
  - **Erros de Aplicação (`ApplicationError`):** `SUBJECT_NOT_FOUND`, `DISCIPLINE_NOT_FOUND`.
  - Qualquer erro acima exibe mensagem inline no modal, mantém o modal aberto, preserva o rascunho e garante 0 escritas e 0 eventos.
  - Falha de persistência/transação (`save` ou `commit`): rollback integral no SQLite, 0 eventos publicados e banner de erro.
  - Falha na recarga tripla após `create()` já commitado (com **"Criar mais"** desmarcado ou marcado): registro permanece persistido, limpa o rascunho, fecha o modal e exibe banner de erro de recarga na página.

## 5. Casos de Teste

### Positivos
- [ ] **TP-01:** Criar subassunto válido sob assunto `active` (disciplina avó `active`, ambos **inicialmente colapsados** na árvore) com espaços nas bordas e múltiplos internos (`"  Controle   Difuso  "`) → `trim` + colapso aplicados (`"Controle Difuso"`), retorna `SubtopicDto` completo (`status: "active"`, `trashedAt: null`, `trashBatchId: null`), publica `subtopic.created` **estritamente após `commit()`**, limpa rascunho no `localStorage`, exibe feedback de sucesso, recarrega a lista, fecha modal e seleciona o novo subassunto expandindo **ambos** os níveis na árvore.
- [ ] **TP-02:** Criar subassunto com o mesmo nome *case-insensitive* de um subassunto existente em **outro assunto `active` da mesma disciplina** (e de outra disciplina) → ambos coexistem `active` em `subtopics` (TS e SQLite real).
- [ ] **TP-03:** Criar subassunto com o mesmo nome de outro subassunto `trashed` no **mesmo assunto** em SQLite real → índice parcial permite, `trashed` original permanece intacto e o novo nasce `active` com `id` distinto.
- [ ] **TP-04:** Criar subassunto com entrada em **`NFD`** (`"E\u0301tica Profissional"`) e outro diferindo apenas por acento no mesmo assunto (`"Ética"` e `"Etica"`) → primeiro normalizado e persistido estritamente em **`NFC`**, e ambos permitidos (*accent-sensitive*) em TS e SQLite.
- [ ] **TP-05:** Criar subassunto com exatamente **120 code points Unicode** após sanitização (incluindo acentos/multi-byte e espaços extras nas bordas totalizando >120 brutos) → aceito e persistido em TS e Rust.
- [ ] **TP-06:** Com **"Criar mais"** marcado, criar **2 subassuntos em sequência** (A e B) → após cada envio, limpa campo e rascunho no `localStorage`, exibe feedback de sucesso, atualiza a lista e mantém o modal aberto com **foco no campo de nome**; ao fechar, **B** permanece selecionado no painel direito com disciplina avó e assunto pai expandidos.
- [ ] **TP-07:** Rascunho (`useFormDraft`) persistido em `localStorage` isolado por `subjectId` → restaurado após desmontar/reabrir o modal no mesmo assunto e removido do `localStorage` após criação bem-sucedida ou descarte explícito.
- [ ] **TP-08:** Metadados de sync (`RN-21`) na criação em SQLite real → `sync_revision` (UUID válido), `sync_base_revision` estritamente `NULL`, `sync_content_hash` não vazio e `updated_at` válido.
- [ ] **TP-09:** Ponto de entrada e contexto pai na UI → ao selecionar assunto `active`, botão **Novo Subassunto** aparece apenas no Inspetor do Assunto (ausente no Header); modal exibe `"<Disciplina> > <Assunto>"` fixo e somente leitura.

### Negativos
- [ ] **TN-01:** Nome vazio (`""`) ou somente espaços (`"   "`) → `EMPTY_NODE_NAME` (inline, modal aberto, rascunho preservado, 0 escritas, 0 eventos).
- [ ] **TN-02:** Nome duplicado *case-insensitive* entre subassuntos `active` do mesmo assunto (ASCII e Unicode `Princípios` × `PRINCÍPIOS`, além de `NFC` × `NFD` e pós-colapso de espaços internos) → `DUPLICATE_SUBTOPIC_NAME` em TS e Rust/SQLite (inline, modal aberto, rascunho preservado, 0 escritas, 0 eventos).
- [ ] **TN-03:** Nome apenas com invisíveis (`\u200B`, `\u2800`), invisível **embutido** (`"Direito\u200BPenal"`) ou caractere de controle (`\n`, `\t`, inclusive `"  \t  "` com submit habilitado na UI) → `INVALID_NODE_NAME` (inline, modal aberto, rascunho preservado, 0 escritas, 0 eventos).
- [ ] **TN-04:** Nome com **121 code points Unicode** após sanitização (TS e Rust) → `NODE_NAME_TOO_LONG` (inline, modal aberto, rascunho preservado, 0 escritas, 0 eventos).
- [ ] **TN-05:** `subjectId` vazio/em branco → `INVALID_IDENTIFIER` (Domínio); `subjectId` inexistente → `SUBJECT_NOT_FOUND` (Aplicação) — ambos com 0 escritas, 0 eventos e `PRAGMA foreign_keys = ON`.
- [ ] **TN-06:** `IdGenerator` retornando `SubtopicId` vazio/em branco → `INVALID_IDENTIFIER` com 0 escritas e 0 eventos.
- [ ] **TN-07:** Visibilidade restrita do botão **Novo Subassunto** → não renderizado quando nada, uma disciplina, um subassunto ou um assunto `trashed` está selecionado.

### Violações
- [ ] **TV-01:** Criar subassunto sob assunto `trashed` com disciplina avó **`active`** (`K-03`) → `SUBJECT_NOT_ACTIVE` em TS e Rust/SQLite, 0 escritas, 0 eventos; na UI, erro inline, modal aberto e rascunho preservado.
- [ ] **TV-02:** Criar subassunto sob disciplina avó `trashed` (tanto com assunto `trashed` por cascata quanto `active`) (`K-03`) → `DISCIPLINE_NOT_ACTIVE` em TS e Rust/SQLite, 0 escritas, 0 eventos; na UI, erro inline, modal aberto e rascunho preservado.
- [ ] **TV-03:** Criar subassunto quando a disciplina avó está ausente no repositório (`K-03`) → `DISCIPLINE_NOT_FOUND` (Aplicação) em TS e Rust/SQLite, 0 escritas e 0 eventos.
- [ ] **TV-04:** Falha no `save` **ou no `commit`** da transação → rollback verificado em leitura posterior no SQLite (0 registros), 0 eventos publicados no `InProcessEventBus` e banner de erro na UI.
- [ ] **TV-05:** *Double-submit* rápido na UI enquanto `isSubmitting` é verdadeiro → comando de criação invocado **exatamente 1 vez** e apenas 1 registro criado.
- [ ] **TV-06:** Falha na recarga tripla após `create()` já commitado (testado com **"Criar mais"** desmarcado e marcado) → registro permanece persistido no SQLite, rascunho limpo no `localStorage`, modal fechado e banner de erro de recarga visível na página.

## 6. Critérios de Aceitação
- [ ] **Domínio puro:** `Subtopic.create(id, subjectId, name)` + `KnowledgeHierarchyPolicy` (`D-02`) criam o agregado `active` com `NodeName` sanitizado (até 120 code points Unicode, `NFC`, bloqueio pré-`trim()` de controle/invisíveis), `SubtopicId` e `SubjectId` imutável, acumulando `subtopic.created` sem dependências de framework/I/O
- [ ] **Aplicação e atomicidade:** valida `K-03` (precedência `SUBJECT_NOT_FOUND → DISCIPLINE_NOT_FOUND → DISCIPLINE_NOT_ACTIVE → SUBJECT_NOT_ACTIVE`) e `K-04` (unicidade por assunto), separa `KnowledgeDomainError` vs `ApplicationError`, persiste sob `TransactionRunner` e publica `subtopic.created` somente pós-`commit()`
- [ ] **Persistência SQLite e IPC:** tabela `subtopics` fiel ao DDL formal com `PRAGMA foreign_keys = ON`, `TransactionBehavior::Immediate`, validação atômica de `K-03` e `K-04` em Rust, índices (`idx_subtopics_active_name_unique`, `idx_subtopics_subject_id`, `idx_subtopics_trash_batch_id`), metadados `RN-21`, retorno tipado sem `panic!` e testes em arquivo SQLite temporário real
- [ ] **UI, i18n e fluxo do modal:** botão **Novo Subassunto** exclusivo no Inspetor sob assunto ativo, modal acessível com contexto pai **Disciplina > Assunto** somente leitura, checkbox **"Criar mais"** com retorno de foco, bloqueio de *double-submit*, tratamento de falha na recarga tripla, rascunho isolado por `subjectId`, seleção do item expandindo os dois níveis na árvore e copy 100% em i18n PT-BR
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec em código, testes, UI ou commits/PRs)
- [ ] Sem alterações fora do escopo da operação Criar Subassunto

## 7. Decisões da Entrevista
- **Q1 (Ponto de entrada na UI):** Botão `+ Novo Subassunto` no Header (Figma) ou exclusivo no Inspetor do Assunto ativo selecionado? → **Decisão:** Exclusivo no Inspetor do Assunto ativo selecionado, com pai fixo (somente leitura) no modal.
- **Q2 (Contexto pai e fluxo do modal):** Exibir apenas o nome do Assunto ou **Disciplina > Assunto**, e manter o fluxo de Assuntos? → **Decisão:** Exibir **Disciplina > Assunto** (somente leitura) e manter o fluxo de Assuntos ("Criar mais", rascunho automático, feedback de sucesso e seleção expandindo os dois níveis na árvore).
- **Q3 (Precedência de erro `K-03`):** Checar disciplina avó antes de assunto (`Opção A`) ou assunto antes de disciplina (`Opção B`)? → **Decisão:** **Opção A** (`SUBJECT_NOT_FOUND → DISCIPLINE_NOT_FOUND → DISCIPLINE_NOT_ACTIVE → SUBJECT_NOT_ACTIVE`), alinhada à causa raiz da cascata `K-05`.
