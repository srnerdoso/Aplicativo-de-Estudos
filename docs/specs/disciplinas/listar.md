---
title: Disciplinas — Listar
mode: recall
status: approved
updated_at: 2026-12-27
---

# Disciplinas — Listar

## 1. Resumo (Memória)
- **Objetivo:** Consultar e exibir disciplinas filtradas por ciclo de vida (`active` ou `trashed`) na tela dedicada de Disciplinas (`RF-01`, `UC-01`, `UC-47`, `RF-138`, `RN-17`), preservando ordenação adequada ao idioma português, visibilidade de metadados da lixeira e consistência de seleção/abas na UI.
- **Fora de escopo:** Busca textual, paginação, contadores de assuntos/questões/materiais ainda inexistentes, e exclusão permanente/expurgo automático da lixeira (`BC-06`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `status` | `"active" \| "trashed"` | Não | Default `"active"` na camada de aplicação. Quando informado no IPC Rust, deve ser estritamente `"active"` ou `"trashed"` (qualquer outro valor é rejeitado com erro semântico). |

- **Pré-condições:** Nenhuma pré-condição funcional. Na infraestrutura, a conexão SQLite deve estar aberta com migrações aplicadas.

## 3. Processamento
- Executar leitura pura via `listDisciplines(deps, { status })`, sem abrir transação de escrita e sem publicar eventos no `InProcessEventBus`.
- No backend Rust (`list_disciplines`), validar `status` quando informado (`"active"` | `"trashed"`) e consultar a tabela `disciplines` filtrando por `lifecycle_status`.
- Na camada de infraestrutura TS (`TauriDisciplineRepository`), mesclar registros persistidos com registros *staged* em memória (quando aplicável) e reidratar `Discipline`, validando invariantes de integridade (ex.: item `trashed` exige `trashedAt` e `trashBatchId` não vazios).
- Ordenar os resultados na camada de aplicação/TS:
  - **Ativas:** ordem alfabética PT-BR (`Intl.Collator("pt-BR")`, sensível corretamente a acentos) com desempate determinístico por `id`.
  - **Lixeira:** mais recentemente excluídas primeiro (`trashedAt DESC`), com desempate alfabético PT-BR e `id`.
- Para itens `trashed`, calcular o tempo restante de retenção (30 dias a partir de `trashedAt` usando `Clock` injetável para testabilidade).
- Na store Zustand (`loadDisciplines` / `setFilter`), controlar concorrência via contador sequencial (`loadSeq`) descartando respostas fora de ordem e limpar `items`/`selectedId` imediatamente ao trocar de aba.

## 4. Saída
- **Retorno / UI:** Retorna `readonly DisciplineDto[]` (`id`, `name`, `status`, `trashedAt`, `trashBatchId`). A UI exibe abas segmentadas (*Ativas* / *Lixeira*), contador de itens, layout *Master-Detail* com auto-seleção do primeiro item (ou preservação da seleção atual se ainda presente) e, na Lixeira, data de exclusão + tempo restante de retenção.
- **Efeitos colaterais:** Nenhum (leitura pura; zero eventos emitidos e zero alteração em `sync_revision`/`updated_at`).
- **Em caso de erro:**
  - Filtro `status` inválido no IPC Rust ou registro `trashed` corrompido: rejeita com erro semântico (`INVALID_LIFECYCLE_TRANSITION`, `INVALID_TRASH_TIMESTAMP` ou `INVALID_IDENTIFIER`).
  - Falha de leitura/armazenamento na UI: encerra `isLoading`, limpa itens antigos em troca de aba e exibe estado de erro com botão **"Tentar novamente"** (sem mascarar o erro exibindo *"Nenhuma disciplina cadastrada"*).

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Aplicação: [list-disciplines.ts](../../../app/src/application/knowledge/list-disciplines.ts)
  - Infraestrutura TS: [tauri-discipline-repository.ts](../../../app/src/infrastructure/knowledge/tauri-discipline-repository.ts), [tauri-discipline-ipc.ts](../../../app/src/infrastructure/knowledge/tauri-discipline-ipc.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store: [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts), [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx)
- **Divergências / Pendências:**
  1. **Ordenação PT-BR e ordenação da Lixeira:** hoje a ordenação depende apenas de `ORDER BY LOWER(TRIM(name)) ASC, id ASC` no SQLite (ASCII-only, jogando acentos como `Álgebra`/`Ética` após `Z`) e não ordena a Lixeira por `trashedAt DESC`.
  2. **Validação de `status` no Rust:** `list_disciplines` não valida o valor recebido em `Option<&str>`, retornando `[]` silenciosamente para valores inválidos.
  3. **Tempo restante de retenção na Lixeira (`UC-47`):** a UI exibe `Enviada em: <data>`, mas ainda não exibe o tempo restante de retenção (30 dias).
  4. **Estado de erro vs. estado vazio na UI:** em falha de `loadDisciplines`, a tela exibe `ErrorBanner` simultaneamente ao estado vazio *"Nenhuma disciplina cadastrada"*, sem botão **"Tentar novamente"**.

## 6. Casos de Teste

### Positivos
- [x] **TP-01:** Listar disciplinas sem informar `status` (default `"active"`) → retorna apenas disciplinas `active` e auto-seleciona o 1º item na store.
- [x] **TP-02:** Listar disciplinas na lixeira (`status: "trashed"`) → retorna apenas `trashed` com `trashedAt` e `trashBatchId` preenchidos.
- [x] **TP-03:** Listagem vazia em Ativas ou Lixeira → retorna `[]`, `selectedId: null` e exibe estado vazio contextual da aba.
- [ ] **TP-04:** Ordenação PT-BR em Ativas (`Álgebra`, `Biologia`, `Ética`, `Física`, `Zootecnia`) e ordenação `trashedAt DESC` com desempate PT-BR na Lixeira, além do cálculo de dias restantes de retenção (30 dias) via `Clock`.
- [x] **TP-05:** Preservação da seleção (`selectedId`) ao recarregar lista quando o item continua presente, e fallback para o 1º item (ou `null`) quando ausente.

### Negativos
- [ ] **TN-01:** Filtro `status` inválido enviado ao comando/repositório Rust (ex.: `"deleted"`, `""`) → rejeitado com erro semântico `INVALID_LIFECYCLE_TRANSITION` (não retorna `[]` silenciosamente).
- [ ] **TN-02:** Falha de leitura (`STORAGE_ERROR`) na UI com lista vazia → encerra `isLoading`, exibe estado de erro com ação **"Tentar novamente"** e não exibe o estado vazio *"Nenhuma disciplina cadastrada"*.
- [x] **TN-03:** Troca de aba (`setFilter`) cujo carregamento falha → limpa `items` da aba anterior imediatamente, evitando vazamento de itens errados na aba selecionada.

### Violações
- [x] **TV-01:** *Race condition* em troca rápida de abas (`Ativas` → `Lixeira`, resposta antiga chegando por último) → resposta obsoleta descartada via `loadSeq`, preservando estado da última aba solicitada.
- [ ] **TV-02:** Leitura pura sem efeitos colaterais → `listDisciplines` não publica eventos no `InProcessEventBus` e não altera `sync_revision` nem `updated_at` no SQLite.
- [ ] **TV-03:** Registro `trashed` corrompido no banco (sem `trashed_at` ou `trash_batch_id`) → bloqueado na reidratação do domínio com erro semântico em vez de renderizar item inválido silencioso.

## 7. Critérios de Aceitação
- [x] **Aplicação e filtro por ciclo de vida:** `listDisciplines` retorna `DisciplineDto[]` filtrado por `"active"` (default) ou `"trashed"`, sem abrir transação nem emitir eventos
- [x] **Persistência SQLite e IPC:** comando tipado `list_disciplines` lê da tabela `disciplines` sem `panic!` e adaptador TS reidrata entidades válidas (mesclando registros *staged* quando presentes)
- [x] **UI Master-Detail, abas e concorrência:** abas segmentadas (*Ativas* / *Lixeira*), contador, layout responsivo *Master-Detail* com auto-seleção/preservação de seleção, 100% em i18n PT-BR, proteção contra *race condition* (`loadSeq`) e limpeza imediata ao trocar de aba
- [ ] **Ordenação PT-BR e Lixeira recente:** Ativas ordenadas com `Intl.Collator("pt-BR")` + `id`; Lixeira ordenada por `trashedAt DESC` + `pt-BR` + `id`
- [ ] **Tempo restante de retenção na Lixeira:** exibição clara de dias restantes (base 30 dias, calculado com `Clock` injetável) para itens `trashed`
- [ ] **Validação estrita de filtro no Rust:** `list_disciplines` rejeita qualquer `status` diferente de `"active"` ou `"trashed"` com erro semântico
- [ ] **Estado de erro dedicado na UI:** falha de carregamento com lista vazia exibe ação **"Tentar novamente"** sem mascarar o erro com o estado vazio de lista zerada
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Listar Disciplinas

## 8. Decisões da Entrevista
- **Q1 (Escopo da visualização):** Exibir contadores de assuntos/questões/materiais ou códigos visuais mostrados no Figma? → **Decisão:** Manter apenas os dados existentes das specs (`name`, `status`, `id` abreviado e `trashedAt` na lixeira) em tela isolada *Master-Detail*, sem campos ou contadores fictícios.
- **Q2 (Ordenação das listas):** Como ordenar Ativas e Lixeira diante da limitação ASCII do SQLite? → **Decisão:** Ordenação alfabética PT-BR (`Intl.Collator("pt-BR")` + desempate por `id`) na camada TS/aplicação para Ativas, e `trashedAt DESC` (mais recentes primeiro) com desempate PT-BR na Lixeira.
- **Q3 (Tempo restante de retenção na Lixeira):** Incluir o indicador de retenção (30 dias, `UC-47`) agora ou adiar para `BC-06`? → **Decisão:** Incluir como pendência desta spec (calculado a partir de `trashedAt + 30 dias` via `Clock` injetável), mantendo o expurgo automático fora de escopo (`BC-06`).
- **Q4 (UX em falha de carregamento):** Como lidar com falha em `loadDisciplines` quando a lista está vazia? → **Decisão:** Separar estado de erro do estado vazio — não exibir *"Nenhuma disciplina cadastrada"* em erro, e oferecer botão **"Tentar novamente"** que dispara `loadDisciplines()`.
- **Q5 (Endurecimento técnico de leitura):** Validar `status` no Rust, testar leitura pura e testar bloqueio de registro `trashed` corrompido? → **Decisão:** Incluir os três (`TN-01`, `TV-02`, `TV-03`) por terem baixo custo e eliminarem falhas silenciosas.
