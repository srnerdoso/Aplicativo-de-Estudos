---
title: Assuntos — Criar
mode: new
status: approved
updated_at: 2026-12-29
---

# Assuntos — Criar

## 1. Resumo (Memória)
- **Objetivo:** Criar um novo assunto (`Subject`) vinculado a uma disciplina existente e ativa na hierarquia de conhecimento (`RF-02`, `UC-02`, `D-01`, `D-02`, `K-02`), garantindo nome sanitizado e único *case-insensitive* entre assuntos ativos da mesma disciplina (`K-04`), persistência transacional sincronizável (`RN-21`) e publicação do evento `subject.created` pós-`commit()`.
- **Fora de escopo:** Criação de assunto órfão (`D-01`), troca de disciplina pai após criação (`K-07`), criação conjunta de subassuntos (`RF-03`), campos extras (cor, ícone, descrição, código sequencial), grafo DAG de pré-requisitos e unicidade *accent-insensitive*.

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `disciplineId` | `string` | Sim | Identificador único (UUID) não vazio após `trim` (`DisciplineId`). Deve referenciar uma disciplina existente em estado `active` (`K-02`); vínculo imutável após criação (`K-07`). |
| `name` | `string` | Sim | Não vazio após `trim` (`K-01`); normalizado em Unicode `NFC`; espaços internos múltiplos colapsados para espaço simples; proibido caracteres invisíveis (*zero-width* / `Cf`, `\u2800`) e de controle (`\n`, `\t`, etc.); máximo de **120 caracteres** após sanitização. |

- **Pré-condições:** A disciplina pai (`disciplineId`) deve existir e estar `active` (`K-02`). Na infraestrutura, `IdGenerator` deve produzir um `SubjectId` não vazio.

## 3. Processamento
- Sanitizar e validar `NodeName` (`K-01`, limite de 120 caracteres, `NFC`, colapso de espaços internos e bloqueio de invisíveis/controle) e validar `DisciplineId` e `SubjectId`.
- Abrir transação atômica via `TransactionRunner` (em Rust, `TransactionBehavior::Immediate`).
- Verificar se a disciplina `disciplineId` existe e está `active` (`K-02`); se ausente, falhar com `DISCIPLINE_NOT_FOUND`; se `trashed`, falhar com `PARENT_DISCIPLINE_NOT_ACTIVE` (ou erro semântico equivalente).
- Verificar unicidade *case-insensitive* (`NFC` + *lowercase*, preservando acentos) entre assuntos `active` da **mesma disciplina** (`K-04`) tanto na camada de aplicação quanto na transação Rust (com índice único parcial SQLite `ON subjects (discipline_id, LOWER(TRIM(name))) WHERE lifecycle_status = 'active'` como proteção adicional ASCII).
- Instanciar `Subject.create(id, disciplineId, name)` em estado `active` e acumular evento `subject.created`.
- Persistir na tabela primária sincronizável `subjects` (`RN-21`) com `sync_revision` (UUID), `sync_base_revision = NULL`, `sync_content_hash` e `updated_at`.
- Somente após o `commit()` da transação, publicar `subject.created` no `InProcessEventBus`.

## 4. Saída
- **Retorno / UI:** Retorna `SubjectDto` (`id`, `disciplineId`, `name`, `status: "active"`, `trashedAt: null`, `trashBatchId: null`).
  - **Ponto de entrada:** Botão **Novo Assunto** exibido exclusivamente no **painel direito (Inspetor da Disciplina)** quando uma disciplina ativa está selecionada (referência visual Editorial Suíço: [Figma SRS v1.0](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?node-id=12-2750)).
  - **Modal:** Exibe a disciplina pai **fixa (somente leitura)**, campo de nome com validação inline e opção **"Criar mais"** (checkbox):
    - **Desmarcado (padrão):** limpa o rascunho (`useFormDraft`), exibe feedback visual de sucesso, recarrega a lista, fecha o modal e seleciona o assunto recém-criado no painel direito (expandindo a disciplina pai na árvore).
    - **Marcado (criação em sequência):** limpa o campo e o rascunho, exibe feedback visual de sucesso, atualiza a lista e mantém o modal aberto com foco no campo de nome para cadastrar o próximo assunto; ao fechar o modal, o último assunto criado permanece selecionado no painel direito.
- **Efeitos colaterais:** Novo registro na tabela `subjects` (`RN-21`), evento `subject.created` emitido pós-commit e limpeza do rascunho salvo no `localStorage`.
- **Em caso de erro:**
  - Validação, duplicidade na mesma disciplina ou disciplina pai ausente/inativa: rejeita com erro semântico (`EMPTY_NODE_NAME`, `DUPLICATE_SUBJECT_NAME`, `DISCIPLINE_NOT_FOUND`, `PARENT_DISCIPLINE_NOT_ACTIVE` ou formato/tamanho), exibe mensagem inline no modal, mantém o modal aberto e preserva o rascunho.
  - Falha de persistência/transação: rollback integral no SQLite, zero eventos publicados e banner de erro.
  - Falha ao recarregar a lista após `create()` já commitado: limpa o rascunho, fecha o modal e exibe banner de erro de recarga na página (evitando falso erro de duplicidade em reenvio).

## 5. Casos de Teste

### Positivos
- [ ] **TP-01:** Criar assunto válido sob disciplina `active` com espaços nas bordas → `trim` aplicado, nasce `active`, emite `subject.created` pós-commit, limpa rascunho, fecha modal e seleciona o novo assunto no painel direito.
- [ ] **TP-02:** Criar assunto com o mesmo nome *case-insensitive* de um assunto existente em **outra disciplina** ativa → permitido (`K-04` tem escopo por disciplina).
- [ ] **TP-03:** Criar assunto com o mesmo nome de outro assunto `trashed` na **mesma disciplina** → permitido (`K-04` vale apenas entre ativos).
- [ ] **TP-04:** Criar assunto com acentos/Unicode (`Álgebra Linear`, `Ética Médica`) → preserva grafia sanitizada em `NFC` e persiste corretamente.
- [ ] **TP-05:** Criação encadeada com checkbox **"Criar mais"** marcado → limpa o campo e o rascunho, exibe feedback visual de sucesso, mantém o modal aberto para o próximo assunto e, ao fechar, mantém o último assunto criado selecionado no painel direito.
- [ ] **TP-06:** Fechar e reabrir modal com rascunho preenchido → rascunho restaurado e limpo automaticamente após criação bem-sucedida ou descarte explícito.

### Negativos
- [ ] **TN-01:** Nome vazio (`""`) ou somente espaços (`"   "`) → erro `EMPTY_NODE_NAME` (inline na UI).
- [ ] **TN-02:** Nome duplicado *case-insensitive* entre assuntos `active` da mesma disciplina (ASCII e Unicode, ex.: `Álgebra` × `ÁLGEBRA`) → erro `DUPLICATE_SUBJECT_NAME` (inline na UI).
- [ ] **TN-03:** Nome duplicado em formas Unicode distintas (`NFC` × `NFD`) na mesma disciplina → rejeitado como `DUPLICATE_SUBJECT_NAME` em TS e Rust.
- [ ] **TN-04:** Nome composto apenas por invisíveis (`\u200B`, `\u2800`), com caracteres de controle (`\n`, `\t`) ou excedendo 120 caracteres → rejeitado com erro de validação inline.
- [ ] **TN-05:** Nome com espaços internos múltiplos (`"Direito   Constitucional"`) → colapsado para `"Direito Constitucional"` e tratado como duplicado se já existir ativo na mesma disciplina.
- [ ] **TN-06:** `disciplineId` vazio/inválido ou inexistente → erro `INVALID_IDENTIFIER` / `DISCIPLINE_NOT_FOUND`.
- [ ] **TN-07:** `IdGenerator` retornando `SubjectId` vazio/branco → erro `INVALID_IDENTIFIER`.

### Violações
- [ ] **TV-01:** Tentar criar assunto vinculado a uma disciplina em estado `trashed` (`K-02`) → bloqueado com erro semântico, sem escrita no SQLite e sem eventos.
- [ ] **TV-02:** Falha no `save` / transação → rollback completo sem escrita parcial e zero eventos publicados no `InProcessEventBus`.
- [ ] **TV-03:** *Double-submit* rápido na UI enquanto `isSubmitting` é verdadeiro → segunda submissão ignorada sem criar duplicata.
- [ ] **TV-04:** Falha na recarga da lista após `create()` já commitado → limpa rascunho, fecha modal e exibe banner de erro de recarga na página.
- [ ] **TV-05:** Metadados de sync (`RN-21`) na criação → `sync_revision` e `sync_content_hash` preenchidos, `updated_at` gravado e `sync_base_revision` nulo.

## 6. Critérios de Aceitação
- [ ] **Domínio puro:** `Subject.create(id, disciplineId, name)` cria o agregado em estado `active` com `NodeName` sanitizado (até 120 chars, `NFC`, sem invisíveis/controle), `SubjectId` e `DisciplineId` imutável, acumulando `subject.created` sem dependências de framework/I/O
- [ ] **Aplicação e atomicidade:** valida existência e estado `active` da disciplina pai (`K-02`), unicidade *case-insensitive* por disciplina (`K-04`), persiste sob `TransactionRunner` e publica `subject.created` somente pós-`commit()`
- [ ] **Persistência SQLite e IPC:** tabela `subjects` fiel ao DDL formal com chave estrangeira para `disciplines(id)`, metadados de sync iniciais (`RN-21`), índice parcial ASCII + checagem Unicode `NFC` em Rust, retorno tipado sem `panic!` e testes em arquivo SQLite temporário real
- [ ] **UI, i18n e fluxo do modal:** botão **Novo Assunto** exclusivo no painel direito sob disciplina ativa selecionada, modal com disciplina pai fixa, checkbox **"Criar mais"** para criação encadeada, feedback visual de sucesso, preservação/limpeza de rascunho via `useFormDraft`, seleção do item criado após fechar o modal e copy 100% em i18n PT-BR (sem IDs de spec)
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Criar Assunto

## 7. Decisões da Entrevista
- **Q1 (Entidade e limite de nome):** Qual o nome do agregado e o limite máximo de caracteres do assunto? → **Decisão:** Agregado `Subject`, mantendo o padrão de Disciplinas com máximo de **120 caracteres**, normalização `NFC` e demais regras de `NodeName`.
- **Q2 (Ciclo de vida e vínculo com disciplina):** Estado inicial e possibilidade de assunto órfão? → **Decisão:** Nasce estritamente `active`, vinculado obrigatoriamente a uma disciplina existente e ativa (`D-01`, `K-02`), sem assunto órfão e com vínculo imutável (`K-07`).
- **Q3 (Disciplina pai no modal):** Disciplina pai fixa (somente leitura) ou seletor de disciplinas ativas? → **Decisão:** Fixa (somente leitura), sempre vinculada à disciplina ativa selecionada na tela.
- **Q4 (Criação em sequência):** Fechar o modal automaticamente ou manter aberto? → **Decisão:** Incluir checkbox **"Criar mais"** (estilo GitHub): desmarcado fecha o modal após criar; marcado limpa o campo e mantém o modal aberto para criar vários assuntos em sequência.
- **Q5 (Feedback, rascunho e eventos):** Exibir feedback visual, limpar rascunho e emitir evento pós-commit? → **Decisão:** Sim — limpar rascunho no sucesso, exibir feedback visual de confirmação e emitir `subject.created` estritamente pós-`commit()`.
- **Q6 (Ponto de entrada na UI):** Onde fica o botão **Novo Assunto**? → **Decisão:** Exclusivamente no painel direito (Inspetor da Disciplina) quando uma disciplina ativa estiver selecionada.
- **Q7 (Seleção após fechar modal):** O assunto recém-criado permanece selecionado? → **Decisão:** Sim — ao fechar o modal, o item criado fica selecionado no painel direito.
