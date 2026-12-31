---
title: Disciplinas — Criar
mode: recall
status: approved
updated_at: 2026-12-30
---

# Disciplinas — Criar

## 1. Resumo (Memória)
- **Objetivo:** Criar uma nova disciplina raiz (`active`) na hierarquia de conhecimento (`RF-01`, `UC-01`, `D-02`), garantindo nome sanitizado e único *case-insensitive* entre disciplinas ativas, persistência transacional sincronizável (`RN-21`) e publicação do evento de domínio pós-`commit()`.
- **Fora de escopo:** Criação conjunta de assuntos/subassuntos, importação em lote, e unicidade *accent-insensitive* (`História` e `Historia` permanecem distintas, pois `K-04` é *case-insensitive*).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `name` | `string` | Sim | Não vazio após `trim` (`K-01`); normalizado em Unicode `NFC`; espaços internos múltiplos colapsados para espaço simples; proibido caracteres invisíveis (*zero-width* / `Cf`) e de controle (`\n`, `\t`, etc.); máximo de **120 caracteres** após sanitização. |

- **Pré-condições:** Nenhuma pré-condição funcional (`UC-01`). Na infraestrutura, `IdGenerator` deve produzir um identificador não vazio (`DisciplineId`).

## 3. Processamento
- Sanitizar e validar `NodeName` (`K-01`, limite de 120 caracteres, `NFC`, colapso de espaços internos e bloqueio de caracteres invisíveis/controle) e validar `DisciplineId`.
- Abrir transação atômica via `TransactionRunner`.
- Verificar unicidade *case-insensitive* (`NFC` + *lowercase*, preservando acentos) entre disciplinas `active` (`K-04`) tanto na camada de aplicação quanto na verificação transacional em Rust (mantendo o índice parcial SQLite `LOWER(TRIM(name))` como proteção adicional para ASCII, sem alterar o DDL formal).
- Instanciar `Discipline.create(id, name)` em estado `active` e registrar evento `discipline.created`.
- Persistir na tabela primária sincronizável `disciplines` (`RN-21`) com `sync_revision` (UUID), `sync_base_revision = NULL`, `sync_content_hash` e `updated_at`.
- Somente após o `commit()` da transação, publicar `discipline.created` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `DisciplineDto` (`status: "active"`). A UI recarrega a lista de disciplinas ativas, seleciona a disciplina recém-criada, limpa o rascunho (`useFormDraft`) e fecha o modal.
- **Efeitos colaterais:** Novo registro em `disciplines` (tabela sincronizável) e evento `discipline.created` emitido pós-commit.
- **Em caso de erro:**
  - Validação ou duplicidade: rejeita com erro semântico (`EMPTY_NODE_NAME`, `DUPLICATE_DISCIPLINE_NAME` ou erro de formato/tamanho), exibe mensagem inline no campo, mantém o modal aberto e preserva o rascunho. Entradas contendo caracteres de controle (`\t`, `\n`, `\r`) ou invisíveis inválidos (ex.: `"  \t  "`) **não** devem ser mascaradas por `trim()` como campo vazio silencioso — o submit permanece habilitado para disparar a validação inline (`INVALID_NODE_NAME`).
  - Falha de persistência/transação: rollback integral no SQLite, zero eventos publicados e exibição de banner de erro.
  - Falha no `list()` após `create()` já commitado: fecha o modal, limpa o rascunho e exibe banner de erro de recarga na página (evitando reenvio que causaria falso erro de duplicidade).

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Domínio: [node-name.ts](../../../app/src/domain/knowledge/node-name.ts), [discipline-id.ts](../../../app/src/domain/knowledge/discipline-id.ts), [Discipline.ts](../../../app/src/domain/knowledge/Discipline.ts)
  - Aplicação: [create-discipline.ts](../../../app/src/application/knowledge/create-discipline.ts)
  - SQLite/Rust: [migrations.rs](../../../app/src-tauri/src/db/migrations.rs), [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs)
  - UI/Store: [DisciplineFormModal.tsx](../../../app/src/presentation/components/DisciplineFormModal.tsx), [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts)
- **Divergências / Pendências:**
  1. **Sanitização e limites de `NodeName` (TS e Rust):** falta aplicar limite máximo de 120 caracteres, rejeitar caracteres invisíveis/de controle e colapsar espaços internos múltiplos.
  2. **Paridade Unicode `NFC` no Rust:** `normalize_name` em `discipline_store.rs` usa apenas `trim().to_lowercase()` (sem normalização `NFC`), podendo divergir de `NodeName` em TS para entradas NFD.
  3. **Resiliência pós-commit na UI:** em `disciplines-store.ts`, uma falha em `useCases.list()` logo após `useCases.create()` mantém o modal aberto com o rascunho intacto em vez de fechar/limpar e mostrar erro de recarga na página.

## 6. Casos de Teste

### Positivos
- [x] **TP-01:** Criar disciplina com nome válido e espaços nas bordas → `trim` aplicado, nasce `active`, emite `discipline.created` pós-commit, UI seleciona e limpa rascunho.
- [x] **TP-02:** Criar disciplina com mesmo nome de outra na lixeira (`trashed`) → permitido (`K-04` vale apenas entre ativas).
- [x] **TP-03:** Criar disciplina com acentos/Unicode (`História`, `Matemática Aplicada`) → preserva grafia sanitizada e persiste corretamente.
- [x] **TP-04:** Fechar e reabrir modal com rascunho preenchido → rascunho restaurado e limpo automaticamente após criação bem-sucedida.

### Negativos
- [x] **TN-01:** Nome vazio (`""`) ou somente espaços (`"   "`) → erro `EMPTY_NODE_NAME` (inline na UI).
- [x] **TN-02:** Nome duplicado *case-insensitive* entre ativas (ASCII e Unicode com acento, ex.: `História` × `HISTÓRIA`) → erro `DUPLICATE_DISCIPLINE_NAME` (inline na UI).
- [x] **TN-03:** Nome duplicado em formas Unicode distintas (`NFC` × `NFD`, ex.: `"Matemática"` × `"Matema\u0301tica"`) → rejeitado como `DUPLICATE_DISCIPLINE_NAME` tanto em TS quanto em Rust.
- [x] **TN-04:** Nome composto apenas por caracteres invisíveis (`\u200B`, `\u2800`), contendo caracteres de controle (`\n`, `\t`, `\r` — inclusive inputs como `"  \t  "` que não podem ser silenciados por `trim()` no botão de envio) ou excedendo 120 caracteres → submit habilitado na UI e rejeitado com erro de validação inline (`INVALID_NODE_NAME`).
- [x] **TN-05:** Nome com espaços internos múltiplos (`"Direito   Civil"`) → colapsado para `"Direito Civil"` e tratado como duplicado se `"Direito Civil"` já estiver ativa.
- [x] **TN-06:** `IdGenerator` retornando identificador vazio/branco → erro `INVALID_IDENTIFIER`.

### Violações
- [x] **TV-01:** Falha no `save` / transação → rollback completo sem escrita parcial e zero eventos publicados no `InProcessEventBus`.
- [x] **TV-02:** *Double-submit* rápido na UI enquanto `isSubmitting` é verdadeiro → segunda submissão ignorada sem criar duplicata.
- [x] **TV-03:** Falha no `list()` após `create()` já commitado → modal fecha, rascunho é limpo e banner de erro de recarga é exibido na página.
- [x] **TV-04:** Metadados de sync (`RN-21`) na criação → `sync_revision` e `sync_content_hash` preenchidos, `updated_at` gravado e `sync_base_revision` nulo.

## 7. Critérios de Aceitação
- [x] **Domínio puro:** `Discipline.create(id, name)` cria o agregado em estado `active` com `NodeName` não vazio após `trim` e `DisciplineId` válido, acumulando `discipline.created` sem dependências de framework/I/O
- [x] **Aplicação e atomicidade:** unicidade *case-insensitive* garantida apenas entre disciplinas ativas (permitindo nome igual a item na lixeira), persistência sob `TransactionRunner` e publicação de `discipline.created` somente pós-`commit()` (zero eventos em rollback)
- [x] **Persistência SQLite e IPC:** tabela `disciplines` fiel ao DDL com metadados de sync iniciais (`sync_revision`, `sync_base_revision = NULL`, `sync_content_hash`, `updated_at`), unicidade *case-insensitive* (índice parcial ASCII + checagem Unicode em Rust), retorno tipado sem `panic!` e testes em arquivo SQLite temporário real
- [x] **UI, i18n e rascunho:** modal acessível (foco inicial, `Escape`/backdrop, bloqueio de *double-submit* via `isSubmitting`), validação inline para nome vazio/duplicado, 100% em i18n PT-BR (sem strings hardcoded nem IDs de spec), recarga da lista ativa selecionando o item criado e preservação/restauração/descarte de rascunho via `useFormDraft`
- [x] **Sanitização e limite de `NodeName` (TS e Rust):** limite máximo de 120 caracteres, colapso de espaços internos múltiplos e rejeição de caracteres invisíveis/de controle
- [x] **Paridade Unicode `NFC` no Rust:** normalização `NFC` aplicada na verificação transacional de unicidade em `discipline_store.rs`
- [x] **Resiliência pós-commit na UI:** falha no `list()` após `create()` fecha o modal, limpa o rascunho e exibe banner de erro de recarga na página
- [x] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [x] Sem alterações fora do escopo da operação Criar Disciplina

## 8. Decisões da Entrevista
- **Q1 (Escopo de campos na criação):** Incluir apenas os campos da spec ou adicionar extras sugeridos pelo Figma (código visual, cor, ícone, descrição)? → **Decisão:** Manter estritamente os campos das specs (`id`, `name`, `lifecycle` e metadados de `sync`), sem campos extras, evitando *scope creep* e mantendo o recorte enxuto.
- **Q2 (Feedback de erro no formulário):** Como apresentar erros de validação/duplicidade e controlar o envio? → **Decisão:** Exibir erros de nome vazio/duplicado **inline** no campo e manter o botão de envio desabilitado enquanto inválido (reservando o banner para erros inesperados/infraestrutura).
- **Q3 (Rascunho ao cancelar/fechar ou falhar):** Limpar o formulário ao fechar/cancelar o modal ou preservar o texto? → **Decisão:** Preservar o rascunho via `useFormDraft` tanto em erro quanto ao fechar/cancelar, restaurando ao reabrir com aviso discreto *"Rascunho restaurado"* e botão *"Descartar rascunho"*; limpar apenas ao criar com sucesso ou ao descartar explicitamente.
- **Q4 (Validação e sanitização de `NodeName`):** Até onde endurecer a validação de nome no `recall`? → **Decisão:** Endurecimento completo — `trim` + normalização `NFC` + limite de 120 caracteres + rejeição de caracteres invisíveis/de controle + colapso de espaços internos múltiplos.
- **Q5 (Falha no `list()` pós-`create()`):** O que fazer na UI se `create()` commitar no banco mas a recarga da lista falhar? → **Decisão:** Fechar o modal, limpar o rascunho e exibir banner de erro de recarga na página para evitar loop de falso erro de duplicidade.
- **Q6 (Unicidade Unicode `NFC` no SQLite):** Adicionar coluna `normalized_name` no DDL ou manter o schema atual? → **Decisão:** Manter o schema SQLite atual (sem nova coluna) e garantir `NFC` + *lowercase* na verificação transacional em Rust, mantendo o índice parcial ASCII como proteção adicional.
