---
name: studyapp-feature-spec
description: Conduz investigação de requisitos (SRS, decisões, UCs, invariantes) e código real, levanta casos de teste candidatos (positivos, negativos e violações), realiza entrevista guiada uma pergunta por vez e gera specs vivas e enxutas por operação em docs/specs/<modulo>/<operacao>.md. Use ao planejar uma operação nova, evoluir comportamento existente ou relembrar/auditar um módulo já implementado antes de chamar writing-plans.
---

# StudyApp Feature Spec (`docs/specs/`)

Workflow **Spec-Anchored** e enxuto para transformar requisitos de `docs/StudyApp/` (e código real, quando já existir) em especificações vivas por **operação/recurso** em `docs/specs/<modulo>/<operacao>.md` — fáceis de relembrar e pequenas o bastante para virar **1 plano = 1 PR revisável**.

---

## 1. Fronteira com Outros Artefatos

* **`docs/StudyApp/`** — Base formal (27 docs, `SRS.md`, decisões, UCs, invariantes). **Não** coloque specs em `docs/StudyApp/` para não interferir no `verify-docs.ps1`.
* **`docs/specs/<modulo>/<operacao>.md`** — **Contrato vivo** da operação (escrito antes ou para relembrar/auditar). Atualizar **no mesmo PR** sempre que uma regra de negócio mudar.
* **Plano (`writing-plans` do Superpowers)** — Tarefas TDD temporárias daquele PR. **Descartar** após o merge.
* **`docs/flows/<modulo>.html`** (`studyapp-flow-visualizer`) — Mapa visual do **código real** pós-implementação via GitNexus.

> [!IMPORTANT]
> **Desacoplamento obrigatório:** marcadores da spec (`TP-*`, `TN-*`, `TV-*`) e referências inline (`RF-*`, `UC-*`, `K-*`, etc.) vivem **exclusivamente** no Markdown de `docs/specs/`. Proibido usá-los em nomes de arquivos, `describe`/`it`, símbolos de código, comentários, mensagens de UI ou títulos de commit/PR.

---

## 2. Granularidade e Localização

* **1 spec por operação/recurso** (ex.: `criar`, `editar`, `excluir`, `listar`), nunca o módulo inteiro.
* **Caminho:** `docs/specs/<modulo>/<operacao>.md` (sempre em `kebab-case`, sem acentos).
* **Tamanho alvo:** ~70–120 linhas (leitura rápida em 1–2 minutos).

---

## 3. Fluxo Obrigatório (6 Passos)

### Passo 1: Definir operação e modo
Identifique o `<modulo>`, a `<operacao>` e o `mode`:
* `new` — operação ainda não implementada.
* `recall` — módulo já existe; objetivo é relembrar o que o SRS pede × o que o código faz e mapear gaps.
* `evolve` — alterar/evoluir regra de uma operação existente.

### Passo 2: Investigar documentação e código
1. Use `studyapp-spec-navigator` para localizar os trechos relevantes em `docs/StudyApp/` (`SRS.md`, decisões, casos de uso, invariantes e tabelas SQLite/sync `RN-21`).
2. Se já houver código da operação (`recall` ou `evolve`), use `gitnexus` para inspecionar o fluxo real em `app/src/` (e `app/src-tauri/`, se houver IPC).

### Passo 3: Busca profunda de casos de teste candidatos (Web + Docs + Código)
Antes de entrevistar o usuário, reúna o **máximo de casos candidatos** combinando **busca na web (`search_web`)** (boas práticas, edge cases clássicos do problema/UX/segurança e armadilhas da stack) com o contexto real encontrado em `docs/StudyApp/` e no código:
* **Positivos (`TP`):** caminhos felizes e variações válidas relevantes.
* **Negativos (`TN`):** entradas inválidas, limites, campos vazios, duplicidade, registro ausente, estado inválido.
* **Violações (`TV`):** quebra de invariantes de domínio, atomicidade (`TransactionRunner`), eventos pós-`commit()`, regras locais vs. sync (`RN-21`), segurança/IA (`AI-03`, `AI-05`, `SEC-01`), imutabilidade de snapshots.

### Passo 4: Resumo curto + entrevista (`/grill-me`)
1. Apresente um **resumo enxuto** do que foi encontrado na documentação (e no código, se existir), incluindo divergências/gaps iniciais.
2. Conduza a entrevista usando **`/grill-me`**:
   * Resolva ambiguidades de entrada, regras de processamento, saída, UX e bordas.
   * Valide os **casos candidatos levantados no Passo 3** para decidir quais fazem sentido **agora** e quais são *overengineering* para adiar/descartar.

### Passo 5: Gravar a spec aprovada
Crie ou atualize `docs/specs/<modulo>/<operacao>.md` seguindo o template da Seção 4 com `status: approved`.

### Passo 6: Encadeamento com `writing-plans` (Superpowers)
Após salvar a spec aprovada, **pare e pergunte ao usuário** se deseja gerar agora o plano de implementação TDD usando a skill `writing-plans` do Superpowers.

---

## 4. Template da Spec (`docs/specs/<modulo>/<operacao>.md`)

```markdown
---
title: <Módulo> — <Operação>
mode: recall | new | evolve
status: draft | grilled | approved | in_progress | done
updated_at: YYYY-MM-DD
---

# <Módulo> — <Operação>

## 1. Resumo (Memória)
- **Objetivo:** <1–2 frases diretas do que esta operação faz>
- **Fora de escopo:** <o que explicitamente não entra nesta operação>

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `<campo>` | `<tipo>` | Sim/Não | <restrição objetiva> |

- **Pré-condições:** <o que precisa ser verdadeiro antes de executar>

## 3. Processamento
- <Passo objetivo do fluxo principal>
- <Validações e invariantes aplicadas (referência inline opcional, ex.: `K-01`)>
- <Transação (`TransactionRunner`), persistência SQLite (local vs. sync) e eventos pós-`commit()`>

## 4. Saída
- **Retorno / UI:** <o que retorna ou é exibido em caso de sucesso>
- **Efeitos colaterais:** <registros criados/alterados, eventos disparados, índices atualizados>
- **Em caso de erro:** <erros semânticos esperados e garantia de rollback sem escrita parcial>

## 5. Estado Atual vs. Gaps *(incluir apenas em `recall` ou `evolve`)*
- **Já implementado:** <resumo curto com links para os arquivos>
- **Divergências / Pendências:** <o que difere do desejado ou falta implementar>

## 6. Casos de Teste

### Positivos
- [ ] **TP-01:** <cenário válido> → <resultado esperado>

### Negativos
- [ ] **TN-01:** <entrada inválida / ausente / duplicada> → <erro esperado>

### Violações
- [ ] **TV-01:** <tentativa de violar invariante/regra crítica> → <bloqueio/erro esperado>

## 7. Critérios de Aceitação
- [ ] <Critério objetivo e verificável>
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados
- [ ] Sem alterações fora do escopo desta operação

## 8. Decisões da Entrevista *(se houver)*
- **Q1:** <pergunta relevante> → **Decisão:** <resposta alinhada>
```

---

## 5. Manutenção (Zero Spec Drift)

* Se uma regra de negócio mudar durante a implementação ou em uma correção futura, **atualize `docs/specs/<modulo>/<operacao>.md` no mesmo PR** e atualize `updated_at` e `status`.
* Ao concluir o PR, marque `status: done` na spec e descarte o plano temporário gerado pelo `writing-plans`.
