---
title: Assuntos — Listar
mode: new
status: approved
updated_at: 2026-12-30
---

# Assuntos — Listar

## 1. Resumo (Memória)
- **Objetivo:** Consultar e exibir assuntos filtrados por ciclo de vida (`active` ou `trashed`) e opcionalmente por disciplina pai (`RF-01`, `RF-02`, `UC-02`, `UC-47`, `RF-138`, `RN-17`), integrando-os à árvore hierárquica *Master-Detail* do *Knowledge Explorer* (aba *Ativas* e aba *Lixeira*) com ordenação PT-BR, agrupamento fiel por lote de exclusão (`D-06`), metadados de retenção e consistência de seleção/concorrência.
- **Fora de escopo:** Busca textual, paginação, grafo de pré-requisitos (DAG), contadores ou placeholders de subtópicos/questões/materiais ainda inexistentes, implementação das ações de mutação (*Renomear*, *Mover para lixeira*, *Restaurar* — cada uma tem spec própria) e exclusão permanente/expurgo automático da lixeira (`BC-06`).
- **Dependência de spec irmã:** A evolução da visualização de Disciplinas para árvore *Master-Detail* com contador de assuntos ativos será refletida em `docs/specs/disciplinas/listar.md` (`mode: evolve`).

## 2. Entrada
| Campo | Tipo | Obrigatório | Regra / Restrição |
|---|---|---|---|
| `status` | `"active" \| "trashed"` | Não | Default `"active"` na camada de aplicação. No IPC Rust (`list_subjects`), `None` retorna todos os status (espelhando `list_disciplines`); quando informado (`Some`), deve ser estritamente `"active"` ou `"trashed"` (sensível a caixa e sem espaços; qualquer outro valor é rejeitado com `INVALID_LIFECYCLE_TRANSITION`). |
| `disciplineId` | `string` | Não | Quando informado, sofre `trim()` antes da filtragem; se resultar vazio, é rejeitado com `INVALID_IDENTIFIER`. Se for válido mas não existir no banco (ou referenciar disciplina de outro status), retorna `[]` (filtro puro, sem erro). |

- **Pré-condições:** Nenhuma pré-condição funcional. Na infraestrutura, a conexão SQLite deve estar aberta com migrações aplicadas (incluindo a tabela `subjects`).

## 3. Processamento
- Executar leitura pura via `listSubjects(deps, { status, disciplineId })`, sem abrir transação de escrita (`TransactionRunner`) e sem publicar eventos no `InProcessEventBus`.
- No backend Rust (`list_subjects`) e no cliente IPC *in-memory* (paridade obrigatória), validar estritamente `status` quando informado e `discipline_id` (`trim()` + não vazio), consultando a tabela `subjects` com os filtros aplicáveis.
- Na camada de infraestrutura TS (`TauriSubjectRepository`), mesclar registros persistidos com registros *staged* em memória aplicando corretamente os filtros `status` e `disciplineId` sobre o conjunto mesclado, e reidratar `Subject` validando todos os invariantes de integridade (rejeitar `discipline_id` vazio, `name` inválido, `lifecycle_status` desconhecido sem fallback silencioso para `active`, `trashed_at` ausente/não-ISO-8601 e `trash_batch_id` ausente/vazio em itens `trashed`).
- Ordenar os resultados na camada de aplicação/TS:
  - **Ativos:** ordem alfabética PT-BR (`Intl.Collator("pt-BR")`, sensível corretamente a acentos) com desempate determinístico por `id`.
  - **Lixeira:** mais recentemente excluídos primeiro (`Date.parse(trashedAt)` descendente, lidando com offsets distintos), com desempate alfabético PT-BR e `id`.
- Para itens `trashed`, calcular o tempo restante de retenção (30 dias a partir de `trashedAt` usando `Clock` injetável para testabilidade).
- **Carregamento conjunto e concorrência na UI (store Zustand):**
  - Carregar `listDisciplines` + `listSubjects` em conjunto (*eager*, sob o mesmo contador sequencial `loadSeq`) para que contadores e botões de expansão estejam prontos com a árvore colapsada.
  - Em **falha parcial** (ex.: `listDisciplines` ok + `listSubjects` com `STORAGE_ERROR`), falhar o carregamento da tela inteira com estado de erro e ação **"Tentar novamente"** — nunca exibir contadores `0` falsos.
  - Na aba **Lixeira**, manter um mapa auxiliar de nomes das disciplinas pais (`disciplineNamesById`, cobrindo inclusive pais `active`) para exibir o contexto do pai em assuntos excluídos isoladamente sem vazar disciplinas ativas na lista da Lixeira.
  - Ao trocar de aba, limpar imediatamente listas (`disciplines`, `subjects`), seleção e `expandedIds` **antes** do retorno assíncrono, descartando respostas ou erros tardios de requisições obsoletas via `loadSeq`.
  - **Seleção e expansão:** auto-selecionar a 1ª raiz (ou `null` se vazio); em reload, preservar a seleção polimórfica (Disciplina ou Assunto) se ainda presente, com fallback para a 1ª raiz (ou `null`); preservar `expandedIds` em reload na mesma aba e resetar ao trocar de aba; colapsar uma disciplina na árvore é puramente visual e mantém o Assunto selecionado no inspetor.

## 4. Saída
- **Retorno / UI:** Retorna `readonly SubjectDto[]` (`id`, `disciplineId`, `name`, `status`, `trashedAt`, `trashBatchId`).
  - **Aba Ativas (*Master-Detail*):** árvore linear à esquerda iniciando **colapsada** por padrão. A linha da Disciplina exibe o contador de assuntos ativos sempre visível em fonte atenuada; quando a disciplina tiver `0` assuntos ativos, o botão/seta de expandir **não** é renderizado no DOM. Assuntos não exibem contador próprio por enquanto.
  - **Aba Lixeira (raiz expansível por lote `trashBatchId`):** itens raiz ordenados por `trashedAt DESC` (desempate PT-BR + `id`):
    1. **Disciplina excluída em cascata:** raiz expansível exibindo resumo atenuado dos assuntos do **mesmo** `trashBatchId` (ex.: `2 assuntos`; oculta seta e resumo se `0` filhos no lote). Ao expandir, lista esses filhos em ordem alfabética PT-BR + `id`.
    2. **Assunto excluído isoladamente (pai `active`):** item raiz próprio exibindo o nome da disciplina pai em contexto atenuado.
    3. **Assunto excluído em lote anterior (`B0`) cujo pai foi excluído depois em outro lote (`B1 !== B0`):** permanece como **raiz própria** (não agrupado dentro de `B1`, respeitando `D-06`), exibindo o nome da disciplina pai em contexto atenuado.
  - **Inspetor à direita (Assunto selecionado):** exibe nome do assunto, disciplina pai, `id` abreviado, status (*Ativo* ou *Na lixeira* com data de exclusão + dias restantes de retenção de 30 dias) e aviso de dependência (`K-06`) quando o pai também estiver na lixeira. Botões de mutação (*Renomear*, *Mover para lixeira*, *Restaurar*) são exibidos **apenas** quando os respectivos handlers/operações estiverem plugados (sem vazamento de escopo no PR de `listar`, e sem placeholders de módulos futuros).
- **Efeitos colaterais:** Nenhum (leitura pura; zero eventos emitidos e zero alteração em `sync_revision`, `sync_base_revision`, `sync_content_hash` ou `updated_at`).
- **Em caso de erro:**
  - Filtro `status` inválido, `disciplineId` vazio ou registro corrompido: rejeita com erro semântico exato (`INVALID_LIFECYCLE_TRANSITION`, `INVALID_IDENTIFIER`, `INVALID_TRASH_TIMESTAMP`, `EMPTY_NODE_NAME` ou `INVALID_NODE_NAME`).
  - Falha total ou parcial de leitura na UI: encerra `isLoading`, limpa itens antigos em troca de aba e exibe estado de erro com botão **"Tentar novamente"** que recarrega os dados (sem mascarar o erro com estado vazio).

## 5. Casos de Teste

### Positivos
- [ ] **TP-01:** Listar ativos sem informar `status` (default `"active"`) em fixture fora de ordem com mistura `active` + `trashed`, iniciais acentuadas (`"Zootecnia"`, `"Álgebra"`, `"Biologia"`, `"Ética"`) e 2 ativos homônimos em disciplinas distintas com IDs invertidos → retorna exatamente os `active` na ordem `["Álgebra", "Biologia", "Ética", "Zootecnia"]` com desempate determinístico por `id`.
- [ ] **TP-02:** Listar filtrando por `disciplineId` (incluindo espaços nas bordas `"  d1  "` → `trim`) em fixture com 2 disciplinas contendo `active` e `trashed`, além de `disciplineId` válido inexistente → retorna exatamente os IDs da disciplina/status pedidos (`active` ou `trashed` + `disciplineId`), e `[]` para disciplina inexistente ou sem assuntos.
- [ ] **TP-03:** Listar lixeira (`status: "trashed"`) com mistura `active` + `trashed`, timestamps com offsets distintos (`Z` vs `-03:00`), empate exato de `trashedAt` (desempatando por PT-BR + `id`) e `Clock` fixo → retorna apenas `trashed` ordenados corretamente e com retenção exata nas bordas (`28 dias`, `1 dia`, `0 dias / expirado`).
- [ ] **TP-04:** Árvore na aba Ativas com disciplina A (`2 active + 1 trashed`) e disciplina B (`0 active`) → inicia colapsada (filhos ausentes do DOM), exibe contador `2` (não `3`) em A, ao expandir A mostra os 2 `active` em PT-BR (sem o `trashed`), e em B o botão de expandir não existe no DOM (`queryByRole` = `null`).
- [ ] **TP-05:** Aba Lixeira com fixture obrigatório contendo: `D1` (`B1`, `t2`) + 2 filhos em `B1` + 1 filho antigo de `D1` em `B0` (`t1`, `B0 !== B1`) + 1 assunto isolado sob `D2` ativa (`B2`, `t3`) → raízes na ordem `[S_D2, D1, S_D1_B0]`, `D1` exibe resumo `2 assuntos` (não `3`) e ao expandir revela somente os 2 de `B1` em PT-BR; `S_D2` e `S_D1_B0` exibem o nome da disciplina pai em contexto atenuado.
- [ ] **TP-06:** Seleção, preservação e Inspetor (parametrizado para: assunto ativo; assunto na lixeira com pai ativo; assunto na lixeira com pai `trashed` + aviso `K-06`) → valida transição Disciplina → Assunto sem dados residuais, preservação de seleção/expansão em reload (e fallback se ausente), manutenção da seleção ao colapsar o pai e ausência explícita de placeholders futuros.

### Negativos
- [ ] **TN-01:** Filtro `status` inválido (`"deleted"`, `""`, `"ACTIVE"`, `" active "`) no Rust (SQLite populado) e no cliente IPC *in-memory* → rejeitado exatamente com `INVALID_LIFECYCLE_TRANSITION` (sem `[]` silencioso).
- [ ] **TN-02:** Filtro `disciplineId` vazio ou só espaços (`""`, `"   "`) no Rust (SQLite populado) e no cliente IPC *in-memory* → rejeitado exatamente com `INVALID_IDENTIFIER`.
- [ ] **TN-03:** Falha de leitura (`STORAGE_ERROR`) total ou parcial (`listDisciplines` ok + `listSubjects` erro) na UI → `isLoading === false`, texto de estado vazio ausente (`null`), exibe botão **"Tentar novamente"** e clicar nele com sucesso na 2ª chamada recupera a árvore.
- [ ] **TN-04:** Troca de aba com promise *deferred* que falha → limpa `disciplines`, `subjects`, seleção e `expandedIds` **enquanto a requisição está pendente** e mantém limpo após a rejeição.

### Violações
- [ ] **TV-01:** *Race condition* em troca rápida de abas (`Ativas` → `Lixeira`) com promises *deferred* controladas → resolvendo req2 primeiro e depois (a) resolvendo req1 e (b) rejeitando req1, `filter`, `disciplines`, `subjects`, seleção, `isLoading` e `loadError` permanecem intactos da req2 (`loadSeq`).
- [ ] **TV-02:** Leitura pura sem efeitos colaterais em SQLite real populado (`active` + `trashed`) → snapshot pré/pós comprova `sync_revision`, `sync_base_revision`, `sync_content_hash` e `updated_at` inalterados; na camada TS, `0` chamadas em `eventBus.publish` e nenhuma abertura de `TransactionRunner`.
- [ ] **TV-03:** Reidratação de registros corrompidos no banco (casos individuais com código exato) → `trashed_at` nulo/vazio/não-ISO-8601 (`INVALID_TRASH_TIMESTAMP`), `trash_batch_id` nulo/branco (`INVALID_IDENTIFIER`), `discipline_id` vazio/branco (`INVALID_IDENTIFIER`), `lifecycle_status` desconhecido ex. `"archived"` (`INVALID_LIFECYCLE_TRANSITION`, sem fallback para `active`) e `name` vazio/inválido (`EMPTY_NODE_NAME`/`INVALID_NODE_NAME`).
- [ ] **TV-04:** Mesclagem *staged* em `TauriSubjectRepository` → registros *staged* de outra disciplina ou com `status` divergente não vazam na listagem filtrada por `status` e `disciplineId`.

## 6. Critérios de Aceitação
- [ ] **Aplicação e filtros:** `listSubjects` retorna `SubjectDto[]` filtrado por `status` (`"active"` default ou `"trashed"`) e opcionalmente `disciplineId` (`trim`), retornando `[]` para disciplina inexistente, sem abrir transação nem emitir eventos.
- [ ] **Persistência SQLite, IPC e paridade *in-memory*:** `list_subjects` lê da tabela `subjects` validando estritamente `status` e `discipline_id` sem `panic!`, o cliente *in-memory* mantém paridade de validação e `TauriSubjectRepository` reidrata estritamente sem fallbacks silenciosos.
- [ ] **Ordenação e retenção:** Ativos ordenados com `Intl.Collator("pt-BR")` + `id`; Lixeira ordenada por `Date.parse(trashedAt) DESC` + PT-BR + `id`, com dias restantes (30 dias via `Clock`).
- [ ] **UI Master-Detail (Ativas e Lixeira):** carregamento conjunto sob mesmo `loadSeq` (falha parcial vai para erro com **"Tentar novamente"**), árvore colapsada com contador atenuado só na Disciplina e sem seta para `0` filhos, Lixeira agrupada estritamente por `disciplineId` + `trashBatchId` (cobrindo os 3 cenários + mapa auxiliar de nomes de pais ativos), seleção polimórfica/expansão consistentes, inspetor enxuto em 100% PT-BR sem vazamento de mutações nem placeholders.
- [ ] Todos os casos `TP`, `TN` e `TV` cobertos por testes automatizados à prova de falso positivo (sem citar IDs da spec no código ou nos testes).
- [ ] Sem alterações fora do escopo da operação Listar Assuntos.

## 7. Decisões da Entrevista
- **Q1 (Layout e estado inicial da árvore):** Layout *Master-Detail* do Figma com árvore linear à esquerda (sem grafo DAG) iniciando **colapsada** e ordenação alfabética PT-BR.
- **Q2 (Contadores na árvore):** Exibir contador sempre visível em fonte atenuada **apenas na Disciplina** (quantidade de assuntos ativos); omitir contador na linha do Assunto até existirem subtópicos/questões.
- **Q3 (Disciplina com 0 assuntos):** Não renderizar o botão/seta de expandir quando a disciplina tiver `0` filhos ativos.
- **Q4 (Exibição na aba Lixeira):** Raiz expansível agrupada estritamente por `disciplineId` + `trashBatchId` (`D-06`), mantendo como raiz própria tanto assuntos excluídos isoladamente (pai ativo, usando mapa auxiliar de nomes) quanto assuntos de lote anterior (`B0 !== B1`) cujo pai foi excluído depois.
- **Q5 (Inspetor à direita para Assunto):** Manter enxuto apenas com dados reais (nome, disciplina pai, `id` abreviado, status/retenção e aviso `K-06` quando pai na lixeira), plugando botões de mutação somente quando suas respectivas operações existirem, sem placeholders futuros.
