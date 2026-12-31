---
title: Disciplinas — Listar
mode: evolve
status: approved
updated_at: 2026-12-30
---

# Disciplinas — Listar

## 1. Resumo (Memória)
- **Objetivo:** Consultar e exibir disciplinas filtradas por ciclo de vida (`active` ou `trashed`) na árvore *Master-Detail* do Explorador de Conhecimento (`RF-01`, `UC-01`, `UC-47`, `RF-138`, `RN-17`, `D-06`), integrando carregamento pareado com Assuntos (`listDisciplines` + `listSubjects`), contador discreto de assuntos ativos por disciplina, árvore iniciando colapsada, agrupamento na lixeira por `disciplineId` + `trashBatchId`, ordenação PT-BR e consistência de seleção polimórfica/abas na UI.
- **Fora de escopo:** Busca textual, paginação, Subassuntos (nível 3), contadores de questões/materiais ainda inexistentes, e exclusão permanente/expurgo automático da lixeira (`BC-06`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `status` | `"active" \| "trashed"` | Não | Default `"active"` na camada de aplicação. No IPC Rust (`list_disciplines`), `None` retorna todos os status; `Some(s)` é sensível a caixa e sem espaços — deve ser estritamente `"active"` ou `"trashed"` (qualquer outro valor, como `"deleted"`, `""`, `" active "`, é rejeitado com `INVALID_LIFECYCLE_TRANSITION`). |

- **Pré-condições:** Nenhuma pré-condição funcional. Na infraestrutura, a conexão SQLite deve estar aberta com migrações aplicadas.

## 3. Processamento
- Executar leitura pura via `listDisciplines(deps, { status })`, sem abrir transação de escrita e sem publicar eventos no `InProcessEventBus`.
- No backend Rust (`list_disciplines`), validar `status` quando informado (`"active"` | `"trashed"`) e consultar a tabela `disciplines` filtrando por `lifecycle_status`.
- Na camada de infraestrutura TS (`TauriDisciplineRepository`), mesclar registros persistidos com registros *staged* em memória (sem vazar registros *staged* de outro `status`) e reidratar `Discipline`, validando invariantes de integridade: `lifecycle_status` desconhecido falha com `INVALID_LIFECYCLE_TRANSITION` (sem fallback silencioso para `active`), e item `trashed` exige `trashedAt` ISO-8601 estrito com timezone e `trashBatchId` não vazio.
- Ordenar os resultados na camada de aplicação/TS:
  - **Ativas:** ordem alfabética PT-BR (`Intl.Collator("pt-BR")`, sensível corretamente a acentos) com desempate determinístico por `id`; filhos (assuntos) ao expandir também seguem ordem PT-BR + `id`.
  - **Lixeira:** raízes heterogêneas (disciplinas `trashed` e assuntos `trashed` raiz) ordenadas por `Date.parse(trashedAt) DESC`, com desempate alfabético PT-BR e `id`; filhos agrupados sob uma disciplina `trashed` seguem ordem PT-BR + `id`.
- Para itens `trashed`, calcular o tempo restante de retenção (30 dias a partir de `trashedAt` usando `Clock` injetável para testabilidade).
- Na store Zustand (`loadDisciplines` / `setFilter`), executar **carregamento pareado *eager*** (`Promise.all([listDisciplines, listSubjects])`) sob o mesmo contador sequencial (`loadSeq`), descartando respostas fora de ordem (tanto resolução quanto rejeição tardias):
  - **Troca de aba (`setFilter`):** limpa `disciplines`, `subjects`, seleção polimórfica e `expandedIds` imediatamente enquanto a requisição está pendente.
  - **Recarga na mesma aba:** preserva `expandedIds` e a seleção polimórfica se o item continuar presente; em falha parcial do `Promise.all` com lista já populada, mantém o snapshot consistente anterior (sem sobrescrever apenas `disciplines` gerando contadores `"0"` falsos) e exibe `shouldShowLoadErrorBanner`.
- Montagem da árvore na UI (alinhada a `assuntos/listar.md`):
  - **Ativas:** cada disciplina aparece como nó raiz **iniciando colapsada** (`expandedIds` vazio), exibindo contador discreto (fonte atenuada) com a quantidade de assuntos `active` vinculados; quando tiver `0` assuntos ativos, **não renderiza o botão/seta de expandir** no DOM. Colapsar uma disciplina é puramente visual e mantém eventual assunto filho selecionado no inspetor.
  - **Lixeira (`D-06`):** cada disciplina `trashed` agrupa como filhos expansíveis **estritamente** os assuntos `trashed` com o mesmo `disciplineId` **e** o mesmo `trashBatchId` (iniciando colapsada, exibindo resumo atenuado dos filhos do lote, ex.: `"2 assuntos"`, omitido junto com a seta quando `0` filhos no mesmo lote). Assuntos de outros lotes ou sob disciplina pai `active` aparecem como raízes próprias, usando o mapa auxiliar `disciplineNamesById` para exibir o contexto do pai sem vazar disciplinas ativas como raízes da lixeira.

## 4. Saída
- **Retorno:** `readonly DisciplineDto[]` (`id`, `name`, `status`, `trashedAt`, `trashBatchId`).
- **UI:** Abas segmentadas (*Ativas* / *Lixeira*), layout *Master-Detail* com árvore hierárquica à esquerda e inspetor à direita.
  - **Seleção:** na carga inicial ou troca de aba, faz auto-seleção da 1ª raiz disponível (na Lixeira pode ser `discipline` ou `subject`; `null` se vazia). Em **recarga na mesma aba** (ou alvo explícito em `viewRestoredInActive`), preserva a seleção polimórfica se o item continuar presente, com fallback para a 1ª raiz (`null` se vazia) — lembrando que mutações (`mover-para-lixeira` e `restaurar`) sobrescrevem esse fallback limpando para `null`.
  - **Estado vazio:** exibido apenas quando o total de **raízes** da aba for `0` (na Lixeira, `0` disciplinas `trashed` **e** `0` assuntos `trashed` raiz). Na Lixeira, exibe data de exclusão + tempo restante de retenção (30 dias).
- **Efeitos colaterais:** Nenhum (leitura pura; zero eventos emitidos e zero alteração em `sync_revision`/`updated_at`).
- **Em caso de erro:**
  - Filtro `status` inválido no IPC Rust ou registro corrompido: rejeita com erro semântico (`INVALID_LIFECYCLE_TRANSITION`, `INVALID_TRASH_TIMESTAMP` ou `INVALID_IDENTIFIER`).
  - Falha em `listDisciplines` ou `listSubjects` durante o carregamento pareado na UI: encerra `isLoading`, evita estado parcial (não renderiza disciplinas com contador `"0"` falso) e exibe estado de erro com botão **"Tentar novamente"** quando a lista estiver vazia (sem mascarar o erro exibindo *"Nenhuma disciplina cadastrada"*) ou `shouldShowLoadErrorBanner` mantendo o snapshot consistente anterior quando já populada.

## 5. Estado Atual vs. Gaps
- **Já implementado:**
  - Aplicação: [list-disciplines.ts](../../../app/src/application/knowledge/list-disciplines.ts)
  - Infraestrutura TS: [tauri-discipline-repository.ts](../../../app/src/infrastructure/knowledge/tauri-discipline-repository.ts), [tauri-discipline-ipc.ts](../../../app/src/infrastructure/knowledge/tauri-discipline-ipc.ts)
  - SQLite/Rust: [discipline_store.rs](../../../app/src-tauri/src/db/discipline_store.rs), [disciplines.rs](../../../app/src-tauri/src/commands/disciplines.rs)
  - UI/Store/Helpers/i18n: [disciplines-store.ts](../../../app/src/presentation/stores/disciplines-store.ts), [DisciplinesPage.tsx](../../../app/src/presentation/components/DisciplinesPage.tsx), [disciplines-view-state.ts](../../../app/src/presentation/lib/disciplines-view-state.ts), [trash-retention.ts](../../../app/src/presentation/lib/trash-retention.ts), [pt-br.ts](../../../app/src/presentation/i18n/pt-br.ts)
- **Divergências / Pendências (Evolução):**
  1. **Carregamento pareado *eager* e `viewRestoredInActive`:** `disciplines-store.ts` ainda chama apenas `listDisciplines`, sem carregar `listSubjects` em paralelo sob o mesmo `loadSeq` (inclusive em `viewRestoredInActive`, que também precisa atualizar/limpar `expandedIds`).
  2. **Fallback silencioso em `fromDisciplineRecord`:** `tauri-discipline-repository.ts` ainda cai silenciosamente em `createActiveState()` para `status` desconhecido em vez de rejeitar com `INVALID_LIFECYCLE_TRANSITION`.
  3. **Árvore expansível, contador discreto e `expandedIds`:** `DisciplinesPage.tsx` ainda renderiza lista plana de disciplinas sem controle de `expandedIds` (iniciando colapsada), sem contador discreto de assuntos ativos e sem omissão do botão de expandir quando `0` filhos.
  4. **Agrupamento na Lixeira (`D-06`) e estado vazio:** `DisciplinesPage.tsx` e `disciplines-view-state.ts` contam apenas `items.length` (disciplinas), exibindo estado vazio incorreto se houver assuntos isolados na lixeira; falta agrupamento por `disciplineId` + `trashBatchId`, resumo atenuado de filhos do lote, `disciplineNamesById` e ordenação heterogênea por `Date.parse(trashedAt) DESC`.
  5. **Seleção polimórfica:** `disciplines-store.ts` ainda usa `selectedId: string | null` em vez de seleção polimórfica (`{ kind: "discipline" | "subject", id: string } | null`).

## 6. Casos de Teste

### Positivos
- [ ] **TP-01:** Listar disciplinas sem informar `status` (default `"active"`, fixture mista com `active` + `trashed` em disciplinas e assuntos) → retorna apenas disciplinas `active`; na store/UI com carregamento pareado, inicia todas colapsadas (`expandedIds` vazio, filhos ausentes do DOM) e auto-seleciona a 1ª raiz na forma polimórfica (`{ kind: "discipline", id }`).
- [ ] **TP-02:** Listar disciplinas na lixeira (`status: "trashed"`, fixture mista com disciplinas `active` e `trashed`) → retorna apenas `trashed` validando `id`, `trashedAt` e `trashBatchId` preenchidos (TS e Rust SQLite real).
- [ ] **TP-03:** Estado vazio na UI (`DisciplinesPage`) → (a) quando `disciplines: []` e `subjects: []`, seleção polimórfica é `null` e exibe estado vazio contextual da aba; (b) na aba `Lixeira` com `0` disciplinas `trashed` e `≥1` assunto `trashed` isolado, **não** exibe *"A lixeira está vazia"* e renderiza o assunto como raiz.
- [x] **TP-04:** Ordenação PT-BR em Ativas (`Álgebra`, `Biologia`, `Ética`, `Física`, `Zootecnia`) e ordenação `Date.parse(trashedAt) DESC` com desempate PT-BR e `id` na Lixeira, além do cálculo de dias restantes de retenção (30 dias) via `Clock`.
- [ ] **TP-05:** Árvore *Ativas* na UI (teste integrado com `DisciplinesPage`, fixture contendo disciplina com `0` assuntos ativos + `≥1` `trashed`, e disciplina com `2` assuntos ativos) → todas iniciam colapsadas (filhos ausentes do DOM); disciplina com `2` ativos exibe contador discreto `"2"` e, ao expandir, mostra estritamente os 2 ativos em ordem PT-BR (excluindo `trashed`); colapsar mantém o assunto filho selecionado no inspetor; disciplina com `0` ativos exibe `"0"` sem botão de expandir no DOM (`queryByRole === null`).
- [ ] **TP-06:** Agrupamento na *Lixeira* (`D-06`, teste integrado com disciplina `D1` em lote `B1`, assunto `S1` de `D1` em `B1`, assunto `S2` de `D1` em lote anterior `B0` e assunto `S3` em `B2` sob disciplina pai `D2` `active`, com timestamps explícitos) → raízes heterogêneas ordenadas por `Date.parse(trashedAt) DESC`; `D1` exibe resumo atenuado (`"1 assunto"`) e ao expandir mostra estritamente `S1` (sem `S2`); `S2` e `S3` aparecem como raízes independentes com contexto do pai (`disciplineNamesById`) sem vazar `D2` como raiz; disciplina na lixeira com `0` filhos no mesmo lote omite resumo e botão de expandir.
- [ ] **TP-07:** Preservação de seleção polimórfica e `expandedIds` → em recarga na mesma aba, preserva tanto `{ kind: "discipline", id }` quanto `{ kind: "subject", id }` e preserva `expandedIds`; quando ausente, faz fallback para a 1ª raiz (incluindo caso na Lixeira onde a 1ª raiz é um Assunto); em troca de aba, reseta `expandedIds` e auto-seleciona a 1ª raiz.

### Negativos
- [ ] **TN-01:** Filtro `status` inválido enviado ao comando/repositório Rust e *in-memory* (ex.: `"deleted"`, `""`, `" active "` com espaços) → rejeitado com erro semântico `INVALID_LIFECYCLE_TRANSITION` (não retorna `[]` silenciosamente).
- [ ] **TN-02:** Falha parcial de leitura (`STORAGE_ERROR`) no carregamento pareado — testar **ambos** os casos (`listDisciplines` falha + `listSubjects` ok, e `listDisciplines` ok + `listSubjects` falha) com lista vazia → encerra `isLoading`, garante `disciplines === []` (nenhuma disciplina renderizada com contador `"0"` falso), exibe estado de erro com ação **"Tentar novamente"** (sem *"Nenhuma disciplina cadastrada"*) e clicar em **"Tentar novamente"** recupera a árvore na 2ª chamada.
- [ ] **TN-03:** Troca de aba (`setFilter`) partindo de estado populado com *promise deferred* → limpa `disciplines`, `subjects`, seleção polimórfica e `expandedIds` **enquanto a requisição está pendente** e mantém limpo após rejeição, evitando vazamento de dados entre abas.

### Violações
- [ ] **TV-01:** *Race condition* em troca rápida de abas (`Ativas` → `Lixeira`) — testar **ambos** os desfechos da requisição obsoleta (`req1` resolvendo tarde **e** `req1` rejeitando tarde após `req2` concluir) → resposta obsoleta descartada via `loadSeq`, preservando `filter`, `disciplines`, `subjects`, seleção polimórfica, `isLoading` e `loadError` de `req2`.
- [x] **TV-02:** Leitura pura sem efeitos colaterais → `listDisciplines` não publica eventos no `InProcessEventBus` e não altera `sync_revision` nem `updated_at` no SQLite.
- [ ] **TV-03:** Registro corrompido na reidratação (`fromDisciplineRecord`) → `lifecycle_status` desconhecido (ex.: `"archived"`, `""`, `"TRASHED"`) falha com `INVALID_LIFECYCLE_TRANSITION` (sem fallback para `active`); registro `trashed` sem `trashed_at`, com timestamp sem timezone/`[UTC]`/`:60` ou sem `trash_batch_id`, ou `name`/`id` inválidos falham com erro semântico.
- [ ] **TV-04:** Mesclagem *staged* em `TauriDisciplineRepository.listByLifecycle` → reflete registros *staged* do `status` solicitado sem vazar registros *staged* de outro `status`.

## 7. Critérios de Aceitação
- [ ] **Aplicação e filtro por ciclo de vida:** `listDisciplines` retorna `DisciplineDto[]` filtrado por `"active"` (default) ou `"trashed"`, sem abrir transação nem emitir eventos
- [ ] **Persistência SQLite, IPC e reidratação:** `list_disciplines` lê da tabela `disciplines` validando `status` (`None` = todos; `Some` estritamente `"active"` | `"trashed"`) sem `panic!`; `TauriDisciplineRepository` mescla *staged* sem vazamento entre status e rejeita `lifecycle_status` desconhecido ou campos corrompidos sem fallback silencioso
- [ ] **UI Master-Detail, árvore hierárquica e concorrência:** carregamento pareado (`listDisciplines` + `listSubjects`) sob `loadSeq` (descartando resoluções e rejeições obsoletas), árvore iniciando colapsada, contador discreto de assuntos ativos por disciplina, omissão do botão de expandir quando `0` filhos, colapso visual preservando seleção de assunto, agrupamento na lixeira por `disciplineId` + `trashBatchId` (`D-06`) com `disciplineNamesById`, seleção polimórfica, preservação de `expandedIds` na mesma aba e limpeza imediata em troca de aba, 100% em i18n PT-BR
- [ ] **Ordenação PT-BR, Lixeira recente e retenção:** Ativas e filhos ordenados com `Intl.Collator("pt-BR")` + `id`; raízes heterogêneas da Lixeira ordenadas por `Date.parse(trashedAt) DESC` + `pt-BR` + `id`, com tempo restante de retenção (30 dias via `Clock`)
- [ ] **Estado de erro e estado vazio na UI:** estado vazio considera total de raízes da aba (disciplinas + assuntos raiz); falha parcial em lista vazia exibe **"Tentar novamente"** sem contadores `"0"` falsos nem estado vazio, e em lista já populada preserva snapshot consistente anterior com banner de erro
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados (sem citar IDs da spec no código ou nos testes)
- [ ] Sem alterações fora do escopo da operação Listar Disciplinas

## 8. Decisões da Entrevista
- **Q1 (Escopo da visualização — spec original):** Exibir contadores de questões/materiais ou códigos visuais do Figma? → **Decisão:** Manter apenas os dados existentes das specs (`name`, `status`, `id` abreviado e `trashedAt` na lixeira); na evolução, incluir apenas o contador discreto de assuntos ativos vinculados na linha da disciplina.
- **Q2 (Ordenação das listas — spec original):** Como ordenar Ativas e Lixeira diante da limitação ASCII do SQLite? → **Decisão:** Ordenação alfabética PT-BR (`Intl.Collator("pt-BR")` + desempate por `id`) na camada TS/aplicação para Ativas, e `Date.parse(trashedAt) DESC` (mais recentes primeiro) com desempate PT-BR e `id` na Lixeira.
- **Q3 (Tempo restante de retenção na Lixeira — spec original):** Incluir o indicador de retenção (30 dias, `UC-47`) agora? → **Decisão:** Sim, calculado a partir de `trashedAt + 30 dias` via `Clock` injetável, mantendo expurgo automático fora de escopo (`BC-06`).
- **Q4 (UX em falha de carregamento — spec original):** Como lidar com falha em `loadDisciplines` quando a lista está vazia? → **Decisão:** Separar estado de erro do estado vazio — não exibir *"Nenhuma disciplina cadastrada"* em erro, e oferecer botão **"Tentar novamente"**.
- **Q5 (Árvore hierárquica, carregamento pareado e agrupamento na Lixeira — evolução alinhada a `assuntos/listar.md`):** Como integrar Assuntos na listagem de Disciplinas? → **Decisão:** Carregamento pareado *eager* (`listDisciplines` + `listSubjects`) sob `loadSeq`, árvore iniciando colapsada, contador discreto de assuntos ativos apenas nas linhas de disciplina, sem seta de expandir quando `0` filhos, e agrupamento na lixeira estritamente por `disciplineId` + `trashBatchId` (`D-06`).
