---
title: Disciplinas — Renomear
mode: recall
status: approved
updated_at: 2026-12-30
---

# Disciplinas — Renomear

## 1. Resumo (Memória)
- **Objetivo:** Renomear uma disciplina ativa existente (`RF-01`, `UC-01`, `D-02`), garantindo nome sanitizado e único *case-insensitive* entre outras disciplinas ativas (`K-04`), persistência transacional com rotação de metadados de sync (`RN-21`) e publicação do evento `discipline.renamed` pós-`commit()`.
- **Fora de escopo:** Renomear disciplinas na lixeira, renomeação em lote, campos extras além do nome, unicidade *accent-insensitive* (`História` × `Historia`), e resolução de conflitos concorrentes multi-dispositivo (`BC-08` Sync).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `disciplineId` | `string` | Sim | Identificador não vazio após `trim` (`DisciplineId`). |
| `name` | `string` | Sim | Não vazio após `trim` (`K-01`); normalizado em Unicode `NFC`; espaços internos múltiplos colapsados para espaço simples; proibido caracteres invisíveis (*zero-width* / `Cf`) e de controle (`\n`, `\t`, etc.); máximo de **120 caracteres** após sanitização. |

- **Pré-condições:** A disciplina identificada por `disciplineId` deve existir e estar em estado `active`.

## 3. Processamento
- Sanitizar e validar `DisciplineId` e `NodeName` (`K-01`, limite de 120 caracteres, `NFC`, colapso de espaços internos e bloqueio de caracteres invisíveis/controle).
- Abrir transação atômica via `TransactionRunner`.
- Buscar a disciplina por `disciplineId`; se ausente, falhar com `DISCIPLINE_NOT_FOUND`.
- Validar que o estado é `active`; se estiver em `trashed`, falhar com `DISCIPLINE_NOT_ACTIVE`.
- **No-op (mesmo nome exato):** se o novo nome sanitizado for exatamente igual ao nome atual (`previousName === newName`), encerrar sem gravar no banco, sem rotacionar `sync_revision` e sem emitir `discipline.renamed` (alteração apenas de caixa, ex.: `Calculus` → `calculus`, **é** mudança real e segue normalmente).
- Verificar unicidade *case-insensitive* (`NFC` + *lowercase*, preservando acentos) entre disciplinas `active` excluindo o próprio `disciplineId` (`K-04`) tanto na aplicação quanto na transação em Rust (mantendo o índice parcial SQLite ASCII sem alterar o DDL).
- Executar `discipline.rename(newName)` (acumula `discipline.renamed`) e persistir em `disciplines` (`RN-21`), rotacionando `sync_base_revision` para a revisão anterior, gerando nova `sync_revision`, recalculando `sync_content_hash` e atualizando `updated_at`.
- Somente após o `commit()`, publicar `discipline.renamed` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `DisciplineDto` atualizado. A UI recarrega a lista no filtro atual, mantém a disciplina selecionada, limpa o rascunho (`discipline:rename:<id>`) e fecha o modal. O botão *"Salvar alterações"* permanece desabilitado quando o campo estiver vazio ou sem mudança após sanitização — porém `isRenameNoOp` deve retornar `false` sempre que o texto bruto contiver caracteres de controle (`\t`, `\n`, `\r`) ou invisíveis inválidos (ex.: `"Direito Civil"` → `"Direito\tCivil"` ou `"Física\n"`), mantendo o submit habilitado para exibir o erro inline (`INVALID_NODE_NAME`).
- **Efeitos colaterais:** Registro atualizado em `disciplines` com metadados de sync rotacionados e evento `discipline.renamed` emitido pós-commit (zero efeitos colaterais em no-op).
- **Em caso de erro:**
  - Validação ou duplicidade: rejeita com erro semântico (`EMPTY_NODE_NAME`, `DUPLICATE_DISCIPLINE_NAME` ou erro de formato/tamanho), exibe erro inline no campo, mantém o modal aberto e preserva o rascunho.
  - Disciplina ausente/na lixeira ou falha de persistência: rollback integral no SQLite, zero eventos publicados e exibição de banner de erro (`DISCIPLINE_NOT_FOUND`, `DISCIPLINE_NOT_ACTIVE` ou erro de infraestrutura).
  - Falha no `list()` após `rename()` já commitado: fecha o modal, limpa o rascunho e exibe banner de erro de recarga na página.

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Domínio: [Discipline.ts](../../../app/src/domain/knowledge/Discipline.ts), [knowledge-hierarchy-policy.ts](../../../app/src/domain/knowledge/knowledge-hierarchy-policy.ts)
  - Aplicação: [rename-discipline.ts](../../../app/src/application/knowledge/rename-discipline.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store: [DisciplineFormModal.tsx](../../../app/src/presentation/components/DisciplineFormModal.tsx), [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx), [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts)
- **Divergências / Pendências:**
  1. **No-op com mesmo nome exato:** `Discipline.rename` e `discipline_store::rename_discipline` hoje persistem, rotacionam `sync_revision` e emitem `discipline.renamed` mesmo quando o nome sanitizado não mudou; na UI, o botão *"Salvar alterações"* também permanece habilitado sem mudança.
  2. **Sanitização e limites de `NodeName` (TS e Rust):** herda a pendência de `criar.md` (máximo de 120 caracteres, colapso de espaços internos múltiplos e rejeição de caracteres invisíveis/de controle).
  3. **Paridade Unicode `NFC` no Rust:** `normalize_name` em `discipline_store.rs` usa apenas `trim().to_lowercase()`, podendo divergir de `NodeName` em TS para entradas NFD.
  4. **Resiliência pós-commit na UI:** em `disciplines-store.ts`, falha no `list()` logo após `rename()` commitado mantém o modal aberto e o rascunho intacto em vez de fechar/limpar e exibir erro de recarga na página.

## 6. Casos de Teste

### Positivos
- [x] **TP-01:** Renomear disciplina ativa para novo nome válido → persiste nome sanitizado, emite `discipline.renamed` pós-commit e mantém disciplina selecionada na UI.
- [x] **TP-02:** Alteração apenas de caixa na própria disciplina (`"Calculus"` → `"calculus"`) → permitida sem colisão consigo mesma e emite `discipline.renamed`.
- [x] **TP-03:** Renomear disciplina ativa para o mesmo nome de outra disciplina na lixeira (`trashed`) → permitido (`K-04` vale apenas entre ativas).
- [x] **TP-04:** Enviar exatamente o mesmo nome após sanitização (`"Física"` → `"  Física  "`) → no-op sem escrita no banco, sem rotação de `sync_revision`, sem evento emitido; na UI, botão *"Salvar alterações"* fica desabilitado.
- [x] **TP-05:** Fechar e reabrir modal de renomeação da mesma disciplina com alteração pendente → rascunho (`discipline:rename:<id>`) restaurado e limpo após renomeação bem-sucedida.

### Negativos
- [x] **TN-01:** Nome vazio (`""`) ou somente espaços (`"   "`) → erro `EMPTY_NODE_NAME` (inline na UI).
- [x] **TN-02:** Colisão *case-insensitive* com outra disciplina ativa (ex.: `"Algebra"` × `"algebra"`) → erro `DUPLICATE_DISCIPLINE_NAME` (inline na UI).
- [x] **TN-03:** Colisão em formas Unicode distintas (`NFC` × `NFD`, ex.: `"Matemática"` × `"Matema\u0301tica"`) → rejeitada como `DUPLICATE_DISCIPLINE_NAME` em TS e Rust.
- [x] **TN-04:** Nome com caracteres invisíveis (`\u200B`, `\u2800`), controle (`\n`, `\t`, `\r` — inclusive quando o texto sanitizado coincidiria com o nome atual, como `"Direito Civil"` → `"Direito\tCivil"` ou `"Física"` → `"Física\n"`, exigindo `isRenameNoOp === false` e submit habilitado), acima de 120 caracteres ou espaços internos múltiplos colidindo após colapso → rejeitado com erro de validação/duplicidade inline.
- [x] **TN-05:** `disciplineId` inexistente ou vazio → erro `DISCIPLINE_NOT_FOUND` / `INVALID_IDENTIFIER`.
- [x] **TN-06:** Tentar renomear disciplina em estado `trashed` → erro `DISCIPLINE_NOT_ACTIVE` validado em domínio (`[x]`), aplicação e Rust (`[x]`).

### Violações
- [x] **TV-01:** Falha no `save` / transação durante renomeação → rollback completo sem escrita parcial e zero eventos `discipline.renamed` publicados no `InProcessEventBus`.
- [x] **TV-02:** *Double-submit* rápido na UI enquanto `isSubmitting` é verdadeiro → segunda submissão ignorada.
- [x] **TV-03:** Falha no `list()` após `rename()` já commitado → modal fecha, rascunho é limpo e banner de erro de recarga é exibido na página.
- [x] **TV-04:** Rotação de metadados de sync (`RN-21`) na renomeação → `sync_base_revision` recebe a `sync_revision` anterior, gera nova `sync_revision`, recalcula `sync_content_hash` e atualiza `updated_at`.

## 7. Critérios de Aceitação
- [x] **Domínio puro:** `Discipline.rename(name)` exige estado `active`, atualiza `NodeName` e acumula `discipline.renamed` sem dependências de framework/I/O
- [x] **Aplicação e atomicidade:** unicidade *case-insensitive* excluindo a própria disciplina (permitindo mudança apenas de caixa), persistência via `TransactionRunner` e publicação de `discipline.renamed` somente pós-`commit()`
- [x] **Persistência SQLite e IPC:** `rename_discipline` em Rust valida ID/nome/estado ativo, rotaciona `sync_base_revision` → `sync_revision`, atualiza `sync_content_hash`/`updated_at` e retorna erro tipado sem `panic!` em testes com arquivo SQLite temporário real
- [x] **UI, i18n e rascunho por disciplina:** modal acessível pré-preenchido com o nome atual, rascunho isolado por disciplina (`discipline:rename:<id>`), validação inline para nome vazio/duplicado, 100% em i18n PT-BR e manutenção da seleção após renomear
- [x] **No-op sem escrita espúria:** renomear para o mesmo nome exato após sanitização retorna sem gravar no banco, sem rotacionar `sync_revision` e sem emitir evento, com botão *"Salvar alterações"* desabilitado na UI enquanto não houver mudança
- [x] **Sanitização e limite de `NodeName` (TS e Rust):** limite máximo de 120 caracteres, colapso de espaços internos múltiplos e rejeição de caracteres invisíveis/de controle
- [x] **Paridade Unicode `NFC` no Rust:** normalização `NFC` aplicada na verificação transacional de unicidade em `discipline_store.rs`
- [x] **Resiliência pós-commit na UI:** falha no `list()` após `rename()` fecha o modal, limpa o rascunho e exibe banner de erro de recarga na página
- [x] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [x] Sem alterações fora do escopo da operação Renomear Disciplina

## 8. Decisões da Entrevista
- **Q1 (No-op com mesmo nome exato):** O que fazer quando o novo nome sanitizado é exatamente igual ao nome atual? → **Decisão:** Tratar como *no-op* no domínio/aplicação/Rust (sem escrita no banco, sem nova `sync_revision` e sem emitir `discipline.renamed`) e desabilitar o botão *"Salvar alterações"* na UI enquanto o nome sanitizado não mudar; alterações apenas de caixa (`"Física"` → `"física"`) continuam sendo permitidas como mudança real.
- **Q2 (Rascunho na renomeação):** Como isolar e limpar rascunhos ao editar disciplinas diferentes? → **Decisão:** Persistir rascunho por disciplina (`discipline:rename:<id>`) via `useFormDraft`, restaurando ao reabrir a mesma disciplina e limpando apenas ao salvar com sucesso ou ao descartar explicitamente.
- **Q3 (Regras compartilhadas e concorrência):** Herdar as decisões de `criar.md` e incluir concorrência multi-dispositivo? → **Decisão:** Herdar integralmente as 3 regras de `criar.md` (`NodeName` com 120 caracteres/colapso de espaços/bloqueio de invisíveis e controle, paridade Unicode `NFC` no Rust e fechamento/limpeza do modal se `list()` falhar pós-commit) e deixar conflitos concorrentes multi-dispositivo fora de escopo (`BC-08` Sync).
