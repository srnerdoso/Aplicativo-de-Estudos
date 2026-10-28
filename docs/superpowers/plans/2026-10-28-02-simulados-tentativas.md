# Modelagem de Simulados e Tentativas (BC-02) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as decisões de modelagem, especificar os casos de uso (`UC-11` a `UC-20`) e construir o Modelo de Domínio Tático do contexto de Simulados e Tentativas (`BC-02`), cobrindo integralmente `RF-15` a `RF-33` e `RN-01` a `RN-05`.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/`: (1) `docs/StudyApp/decisions/decisoes-simulados-tentativas.md` fechando as decisões de projeto `DS-01` a `DS-06` exigidas pela seção 27 do SRS ("estrutura exata da entidade `Attempt`", "histórico de alterações de respostas", regras de seleção e pausa); (2) `docs/StudyApp/modeling/usecases/simulados-tentativas.md` detalhando os casos de uso e fluxos; (3) `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md` definindo os agregados `Simulation` e `Attempt`, value objects, invariantes, serviços e eventos.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `stateDiagram-v2`), PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-15 — Criação de simulados\|RF-15]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Não introduzir requisitos funcionais novos; toda regra deve apontar para RF/RN ou decisão `DS-XX` / `D-XX`.
- O domínio não conhece SQLite ou Gemini (`SRS §25`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de Simulados e Tentativas (DS-01 a DS-06)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-simulados-tentativas.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-organizacao-conhecimento.md`, `modelo-dominio-questoes.md`, `context-map.md`.
- Produces:
  - Arquivo `decisoes-simulados-tentativas` com 6 headings exatos:
    - `DS-01 — Separação entre os agregados Simulation e Attempt`
    - `DS-02 — Momento da captura do QuestionSnapshot`
    - `DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision`
    - `DS-04 — Correção imediata vs ao final e avaliação de resposta aberta`
    - `DS-05 — Semântica dos critérios de seleção automática`
    - `DS-06 — Exclusão de Simulado vs Tentativas`

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: Simulados e Tentativas (BC-02)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 6, seção 16 (`RN-01` a `RN-05`) e seção 27 ("estrutura exata da entidade `Attempt`", "histórico de alterações de respostas", "seleção de questões", "regras de simulados") do [[SRS]].

---

### DS-01 — Separação entre os agregados Simulation e Attempt

**Contexto:** um simulado pode ser refeito múltiplas vezes pelo usuário ([[SRS#RF-30 — Nova tentativa|RF-30]]), e cada execução deve ser preservada como uma tentativa independente sem sobrescrever as anteriores ([[SRS#RN-01 — Independência das tentativas|RN-01]], [[SRS#RN-02 — Histórico|RN-02]]).

**Decisão:**
- `Simulation` (definição/molde do simulado) e `Attempt` (execução/tentativa realizada) são **agregados independentes**.
- `Simulation` armazena o título, o modo de criação (`Manual` ou `Criteria`), a lista ordenada de `QuestionId` selecionados para aquele simulado, os critérios usados na geração (`SelectionCriteria`, quando aplicável) e a configuração de momento de correção (`CorrectionTiming`: `AfterEachQuestion` ou `OnFinish` — [[SRS#RF-24 — Correção configurável|RF-24]]).
- `Attempt` referencia `Simulation` por `simulationId` e possui ciclo de vida próprio (`InProgress` ↔ `Paused` → `Completed`).

**Justificativa:** [[SRS#RF-93 — Dados sincronizados|RF-93]] sincroniza simulados e tentativas como coleções distintas, e [[SRS#RF-49 — Exclusão de tentativa|RF-49]] permite excluir uma tentativa individual sem excluir o simulado.

---

### DS-02 — Momento da captura do QuestionSnapshot

**Contexto:** [[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas|D-05]] e [[SRS#RF-29 — Registro completo da tentativa|RF-29]] determinam que a tentativa registre um snapshot da questão apresentada. Como o usuário pode refazer um simulado meses depois ([[SRS#RF-30 — Nova tentativa|RF-30]]), a questão pode ter sido corrigida entre uma tentativa e outra.

**Decisão:**
- O `QuestionSnapshot` é capturado **no início de cada `Attempt`** (ou quando a questão é carregada naquela tentativa), refletindo o estado vigente da `Question` naquele momento.
- Enquanto a tentativa está `InProgress` ou `Paused`, ou após estar `Completed`, ela utiliza exclusivamente os seus `QuestionSnapshot`s internos.
- Quando o usuário inicia uma **nova tentativa** (`RF-30`), os snapshots da nova tentativa são gerados a partir do estado atual das questões ativas do simulado. Se alguma questão do simulado estiver na lixeira ou tiver sido excluída permanentemente no momento da nova tentativa, ela é omitida da nova tentativa com aviso ao usuário, preservando intactas as tentativas anteriores.
- Para permitir que as estatísticas por dimensão ([[SRS#RF-32 — Resultado do simulado|RF-32]], [[SRS#RF-36 — Dimensões estatísticas|RF-36]]) sejam fiéis ao momento ou reconstruídas, o `QuestionSnapshot` passa a incluir também `effectiveNodes: KnowledgeNodeRef[]` (nós temáticos ativos + ancestrais no momento da tentativa), resolvendo antecipadamente a pendência `PA-02` de [[modelo-dominio-questoes]].

---

### DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision

**Contexto:** o usuário pode alterar uma resposta livremente durante o simulado ([[SRS#RF-25 — Alteração durante o simulado|RF-25]]) e também **após a finalização** ([[SRS#RF-26 — Alteração após finalização|RF-26]]), mas somente as alterações posteriores à finalização exigem preservação de histórico com resposta anterior, nova resposta e data/hora ([[SRS#RF-27 — Histórico de alteração|RF-27]], [[SRS#RN-04 — Histórico de alteração|RN-04]]) e recálculo do resultado da tentativa original ([[SRS#RF-28 — Recalcular tentativa|RF-28]], [[SRS#RN-03 — Alteração posterior|RN-03]]).

**Decisão:**
- Cada `Attempt` contém uma coleção ordenada de `QuestionResponse` (uma por questão apresentada na tentativa).
- Durante `InProgress`:
  - `submitOrChangeAnswer(questionId, userAnswer, elapsedSecondsDelta)` substitui `currentAnswer` diretamente e acumula `elapsedSeconds` ([[SRS#RF-52 — Tempo por questão|RF-52]]), **sem** gerar entradas em `AnswerRevision`.
- Após `Completed`:
  - `amendAnswerAfterCompletion(questionId, newAnswer, evaluation, amendedAt)` cria um value object `AnswerRevision { previousAnswer, newAnswer, previousCorrectness, newCorrectness, amendedAt }`, anexa à lista `revisions` daquela `QuestionResponse`, atualiza `currentAnswer` e `evaluation`, e recalcula imediatamente o `AttemptResult` da tentativa original, sem alterar `elapsedSeconds` da execução.

---

### DS-04 — Correção imediata vs ao final e avaliação de resposta aberta

**Contexto:** [[SRS#RF-24 — Correção configurável|RF-24]] permite configurar o momento da correção; [[SRS#RF-10 — Correção de resposta aberta|RF-10]] e [[SRS#RN-05 — Resposta aberta|RN-05]] tratam da avaliação de respostas abertas por IA (com registro do modelo utilizado), e [[SRS#RF-75 — Revisão de correção|RF-75]] permite ao usuário aceitar, rejeitar ou editar manualmente essa avaliação.

**Decisão:**
- Questões objetivas (`SingleChoice`, `MultipleChoice`, `TrueFalse`) são avaliadas deterministicamente pelo domínio (`ObjectiveAnswerEvaluator`). Em `MultipleChoice`, considera-se acerto (`isCorrect = true`) quando o conjunto de opções marcadas pelo usuário é exatamente igual a `correctOptionIds`.
- O atributo `CorrectionTiming` do simulado (`AfterEachQuestion` | `OnFinish`) governa quando a correção e a explicação são **reveladas/consolidadas** durante a tentativa:
  - Em `AfterEachQuestion`, o usuário pode solicitar a verificação imediata da questão atual antes de avançar; ainda assim, conforme [[SRS#RF-25 — Alteração durante o simulado|RF-25]], ele pode alterar a resposta antes de finalizar o simulado.
  - Em `OnFinish`, todas as avaliações são consolidadas no comando `completeAttempt()`.
- Para questões `OpenEnded`, a avaliação é representada pelo value object `OpenAnswerEvaluation`:
  - Quando avaliada por IA: `{ isCorrect: boolean, scoreRatio: number (0..1), feedback: string, evaluatedBy: 'ai', aiModel: string, reviewStatus: 'pending_review' | 'accepted' | 'edited_by_user' }` (atendendo [[SRS#RF-29 — Registro completo da tentativa|RF-29]] e [[SRS#RN-05 — Resposta aberta|RN-05]]).
  - Quando o usuário revisa ([[SRS#RF-75 — Revisão de correção|RF-75]]) ou avalia manualmente offline ([[SRS#RF-145 — Operação offline|RF-145]]): o usuário pode aceitar a avaliação da IA, rejeitá-la/invertê-la ou editar o parecer e o status de acerto (`evaluatedBy: 'user'` ou `reviewStatus: 'edited_by_user'`, preservando `aiModel` se houve avaliação prévia da IA).

---

### DS-05 — Semântica dos critérios de seleção automática

**Contexto:** [[SRS#RF-17 — Seleção automática|RF-17]] a [[SRS#RF-20 — Mistura de assuntos|RF-20]] permitem montar simulados combinando critérios (aleatoriedade, não respondidas, erradas anteriormente, pontos fracos, dificuldade) e restrições de mistura de disciplinas e assuntos.

**Decisão:**
- O serviço de domínio `QuestionSelectionService` recebe o universo de questões elegíveis (`Approved` e `Active` — invariante `Q-11`) e o resumo de histórico do usuário (`StudyHistorySnapshot`) e aplica:
  1. **Filtro de escopo temático e mistura:**
     - Se `allowMixedDisciplines == false`, todas as questões selecionadas devem pertencer à única `DisciplineId` informada.
     - Se `allowMixedSubjects == false`, todas as questões selecionadas devem pertencer ao único `SubjectId` informado.
  2. **Filtro de dificuldade:** se `difficulties` for informado, restringe às dificuldades escolhidas.
  3. **Filtros de histórico (combináveis):**
     - `onlyUnanswered`: questões nunca respondidas em tentativas `Completed` ativas;
     - `previouslyWrong`: questões cujo último resultado em tentativa `Completed` ativa foi erro (ou que já tiveram erro, conforme flag `wrongScope: 'last_attempt' | 'ever'`);
     - `weakPointsOnly`: questões classificadas em nós atualmente identificados como `WeakPoint`.
     - Quando múltiplos filtros de histórico (`onlyUnanswered`, `previouslyWrong`, `weakPointsOnly`) são marcados simultaneamente, aplica-se **união priorizada** (ex.: prioriza pontos fracos e erradas, completando com inéditas até atingir `desiredCount`).
  4. **Ordenação/Amostragem:** se `randomize == true`, embaralha com semente reproduzível opcional (`seed`) e seleciona até `desiredCount`.

---

### DS-06 — Exclusão de Simulado vs Tentativas

**Contexto:** todos os dados excluídos passam pela lixeira ([[SRS#RF-138 — Lixeira|RF-138]]), e [[SRS#RF-49 — Exclusão de tentativa|RF-49]] permite excluir uma tentativa individual, enquanto [[SRS#RF-51 — Exclusão das estatísticas|RF-51]] exige que dados excluídos não influenciem estatísticas.

**Decisão:**
- Mover uma `Attempt` individual para a lixeira a torna `Trashed`; imediatamente ela deixa de contar para as estatísticas e pontos fracos ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]]).
- Mover um `Simulation` para a lixeira move em cascata (com o mesmo `TrashBatchId`) as suas `Attempt`s ativas; restaurar o `Simulation` restaura as `Attempt`s do mesmo `TrashBatchId` (mesmo padrão de [[decisoes-organizacao-conhecimento#D-06 — Exclusão de nós com descendentes ou questões|D-06]]).
~~~~

- [x] **Step 2: Verificar os 6 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-simulados-tentativas.md" -Pattern "^### DS-0[1-6] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-simulados-tentativas.md
git commit -m "docs: record modeling decisions DS-01 to DS-06 for simulations and attempts"
```

---

### Task 2: Especificar os Casos de Uso de Simulados e Tentativas (UC-11 a UC-20)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/simulados-tentativas.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-15` a `RF-33`, `RN-01` a `RN-05`), `decisoes-simulados-tentativas.md` (`DS-01` a `DS-06`), `modelo-dominio-questoes.md`.
- Produces: catálogo e especificação dos casos de uso `UC-11` a `UC-20` no arquivo `simulados-tentativas`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Casos de Uso: Simulados e Tentativas (BC-02)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Avaliação: Simulados e Tentativas (`BC-02`)**, cobrindo [[SRS#RF-15 — Criação de simulados|RF-15]] a [[SRS#RF-33 — Comparação de tentativas|RF-33]] e [[SRS#RN-01 — Independência das tentativas|RN-01]] a [[SRS#RN-05 — Resposta aberta|RN-05]].

Fontes:
- [[SRS]] — DRS v1.0 consolidado;
- [[context-map]] — fronteiras e contratos com `BC-01`, `BC-03` e `BC-05`;
- [[decisoes-simulados-tentativas]] — decisões `DS-01` a `DS-06`.

## 2. Atores

- **Usuário (Ator primário):** cria simulados, executa tentativas, pausa/retoma, navega entre questões, revisa correções de resposta aberta, altera respostas antes ou após finalizar e consulta/compara resultados.
- **Provedor de IA (Ator secundário, via `BC-05`):** realiza a avaliação assistida de respostas abertas quando solicitado e disponível ([[SRS#RF-10 — Correção de resposta aberta|RF-10]], [[SRS#RN-05 — Resposta aberta|RN-05]]).

## 3. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-11` | Criar simulado manualmente | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-16 — Seleção manual\|RF-16]], [[SRS#RF-24 — Correção configurável\|RF-24]] | Montar um simulado escolhendo questões individualmente e configurando o momento da correção. |
| `UC-12` | Criar simulado automaticamente por critérios | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-17 — Seleção automática\|RF-17]] a [[SRS#RF-20 — Mistura de assuntos\|RF-20]], [[SRS#RF-24 — Correção configurável\|RF-24]], [[SRS#RF-44 — Simulado de recuperação\|RF-44]] | Gerar um simulado combinando critérios temáticos, mistura, dificuldade, ineditismo, erros anteriores e pontos fracos. |
| `UC-13` | Iniciar ou refazer tentativa de simulado | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RF-30 — Nova tentativa\|RF-30]], [[SRS#RN-01 — Independência das tentativas\|RN-01]], [[SRS#RN-02 — Histórico\|RN-02]] | Iniciar uma nova tentativa independente capturando os `QuestionSnapshot`s vigentes. |
| `UC-14` | Responder questões e navegar durante o simulado | [[SRS#RF-23 — Navegação\|RF-23]], [[SRS#RF-24 — Correção configurável\|RF-24]], [[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[SRS#RF-52 — Tempo por questão\|RF-52]] | Navegar livremente, registrar ou alterar respostas antes da finalização e contabilizar tempo por questão. |
| `UC-15` | Pausar e retomar tentativa | [[SRS#RF-21 — Pausar simulado\|RF-21]], [[SRS#RF-22 — Retomar simulado\|RF-22]] | Interromper uma tentativa em andamento preservando respostas e tempos acumulados e retomá-la depois. |
| `UC-16` | Finalizar tentativa e avaliar respostas | [[SRS#RF-10 — Correção de resposta aberta\|RF-10]], [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RF-31 — Histórico de tentativas\|RF-31]], [[SRS#RF-32 — Resultado do simulado\|RF-32]], [[SRS#RN-05 — Resposta aberta\|RN-05]] | Encerrar a tentativa, corrigir questões objetivas e abertas, registrar o modelo de IA (quando aplicável) e consolidar o resultado completo. |
| `UC-17` | Revisar avaliação de resposta aberta | [[SRS#RF-10 — Correção de resposta aberta\|RF-10]], [[SRS#RF-75 — Revisão de correção\|RF-75]], [[SRS#RN-05 — Resposta aberta\|RN-05]] | Aceitar, rejeitar ou editar manualmente a correção de uma resposta aberta realizada por IA. |
| `UC-18` | Alterar resposta após finalização e recalcular tentativa | [[SRS#RF-26 — Alteração após finalização\|RF-26]], [[SRS#RF-27 — Histórico de alteração\|RF-27]], [[SRS#RF-28 — Recalcular tentativa\|RF-28]], [[SRS#RN-03 — Alteração posterior\|RN-03]], [[SRS#RN-04 — Histórico de alteração\|RN-04]] | Modificar uma resposta em tentativa já finalizada, preservando o histórico de alteração e atualizando o resultado original. |
| `UC-19` | Consultar resultado e comparar tentativas | [[SRS#RF-31 — Histórico de tentativas\|RF-31]], [[SRS#RF-32 — Resultado do simulado\|RF-32]], [[SRS#RF-33 — Comparação de tentativas\|RF-33]] | Visualizar todas as métricas da tentativa e compará-la com tentativas anteriores do mesmo simulado. |
| `UC-20` | Excluir simulado ou tentativa | [[SRS#RF-49 — Exclusão de tentativa\|RF-49]], [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[SRS#RF-138 — Lixeira\|RF-138]] | Mover uma tentativa individual ou um simulado (com suas tentativas) para a lixeira. |

## 4. Diagrama de Fluxo dos Casos de Uso

```mermaid
flowchart TD
    UC11["UC-11 Criar simulado manualmente"] --> UC13["UC-13 Iniciar/refazer tentativa"]
    UC12["UC-12 Criar simulado por critérios"] --> UC13
    UC13 --> UC14["UC-14 Responder e navegar"]
    UC14 <--> UC15["UC-15 Pausar e retomar"]
    UC14 --> UC16["UC-16 Finalizar tentativa e avaliar"]
    UC16 --> UC17["UC-17 Revisar correção aberta"]
    UC16 --> UC18["UC-18 Alterar resposta pós-finalização"]
    UC16 --> UC19["UC-19 Consultar e comparar tentativas"]
    UC17 --> UC19
    UC18 --> UC19
```

## 5. Detalhamento dos Casos de Uso

### UC-11 — Criar simulado manualmente
1. O usuário informa o título do simulado e o modo de correção (`AfterEachQuestion` ou `OnFinish` — [[SRS#RF-24 — Correção configurável|RF-24]]).
2. O usuário pesquisa e seleciona individualmente uma ou mais questões elegíveis (`Approved` e `Active` — invariante `Q-11`).
3. O sistema valida que a seleção contém ao menos 1 questão elegível e não possui IDs duplicados.
4. O sistema persiste o agregado `Simulation` com modo `Manual`.

### UC-12 — Criar simulado automaticamente por critérios
1. O usuário define o título, a quantidade desejada de questões (`desiredCount`), o modo de correção e os critérios ([[SRS#RF-18 — Critérios de seleção|RF-18]] a [[SRS#RF-20 — Mistura de assuntos|RF-20]]):
   - se permite mistura de disciplinas e/ou assuntos;
   - nós temáticos alvo;
   - dificuldades desejadas;
   - filtros de histórico: não respondidas, erradas anteriormente, pontos fracos;
   - aleatoriedade.
2. O serviço `QuestionSelectionService` seleciona as questões elegíveis conforme [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática|DS-05]].
3. Se o número de questões encontradas for zero, o sistema informa o usuário e impede a criação; se for menor que `desiredCount`, apresenta a quantidade disponível para confirmação.
4. O sistema persiste o `Simulation` com os `QuestionId`s selecionados e o `SelectionCriteria` utilizado.

### UC-13 — Iniciar ou refazer tentativa de simulado
1. O usuário seleciona um `Simulation` ativo e solicita iniciar (primeira execução ou nova tentativa — [[SRS#RF-30 — Nova tentativa|RF-30]]).
2. O sistema recupera as questões ativas do simulado e constrói um `QuestionSnapshot` imutável para cada uma ([[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]]).
3. O sistema cria uma nova instância de `Attempt` com estado `InProgress`, preservando intactas todas as tentativas anteriores ([[SRS#RN-01 — Independência das tentativas|RN-01]], [[SRS#RN-02 — Histórico|RN-02]]).

### UC-14 — Responder questões e navegar durante o simulado
1. Durante `InProgress`, o usuário navega livremente para qualquer questão anterior ou posterior ([[SRS#RF-23 — Navegação|RF-23]]) e pode acessar outras áreas do aplicativo mantendo a tentativa ativa ([[SRS#RF-127 — Navegação durante simulado|RF-127]]).
2. Ao interagir com uma questão, o sistema contabiliza o tempo dedicado àquela questão ([[SRS#RF-52 — Tempo por questão|RF-52]]) e registra a resposta.
3. O usuário pode alterar a resposta quantas vezes desejar antes da finalização ([[SRS#RF-25 — Alteração durante o simulado|RF-25]]).
4. Se o simulado estiver configurado com `AfterEachQuestion`, o usuário pode visualizar o feedback imediato da questão respondida.

### UC-15 — Pausar e retomar tentativa
1. O usuário solicita pausar a tentativa em andamento ([[SRS#RF-21 — Pausar simulado|RF-21]]).
2. O sistema interrompe o cronômetro da questão atual, persiste o índice da questão corrente, as respostas parciais e os tempos acumulados, e muda o estado para `Paused`.
3. Posteriormente, o usuário solicita retomar a tentativa ([[SRS#RF-22 — Retomar simulado|RF-22]]); o sistema restaura o estado exato e retorna para `InProgress`.

### UC-16 — Finalizar tentativa e avaliar respostas
1. O usuário solicita finalizar a tentativa.
2. O sistema avalia todas as questões objetivas comparando a resposta com o gabarito do `QuestionSnapshot`.
3. Para questões de resposta aberta (`OpenEnded`):
   - Se o provedor de IA estiver disponível, solicita avaliação ao agente corretor (`BC-05`), registrando o parecer, o status de acerto/erro e o `aiModel` utilizado ([[SRS#RF-10 — Correção de resposta aberta|RF-10]], [[SRS#RF-29 — Registro completo da tentativa|RF-29]], [[SRS#RN-05 — Resposta aberta|RN-05]]).
   - Se estiver offline ou sem provedor, permite autoavaliação pelo usuário comparando com `expectedAnswer` do snapshot.
4. O sistema transiciona a tentativa para `Completed`, calcula o `AttemptResult` completo ([[SRS#RF-32 — Resultado do simulado|RF-32]]) e emite o evento `AttemptCompleted`.

### UC-17 — Revisar avaliação de resposta aberta
1. Em uma tentativa que contenha questão aberta avaliada pela IA, o usuário inspeciona a correção ([[SRS#RF-75 — Revisão de correção|RF-75]]).
2. O usuário escolhe aceitar a correção, rejeitá-la (invertendo acerto/erro) ou editar manualmente o feedback/nota.
3. Se a revisão ocorrer após a finalização e alterar o acerto/erro da questão, o sistema registra a revisão e recalcula o resultado da tentativa.

### UC-18 — Alterar resposta após finalização e recalcular tentativa
1. Em uma tentativa `Completed`, o usuário seleciona uma questão e informa uma nova resposta ([[SRS#RF-26 — Alteração após finalização|RF-26]]).
2. O sistema registra um item de `AnswerRevision` contendo a resposta anterior, a nova resposta e a data/hora da alteração ([[SRS#RF-27 — Histórico de alteração|RF-27]], [[SRS#RN-04 — Histórico de alteração|RN-04]]).
3. O sistema reavalia a questão, atualiza o `AttemptResult` da própria tentativa original ([[SRS#RF-28 — Recalcular tentativa|RF-28]], [[SRS#RN-03 — Alteração posterior|RN-03]]) e emite `AttemptAnswerAmended`.

### UC-19 — Consultar resultado e comparar tentativas
1. O usuário abre o resultado de uma tentativa `Completed` e visualiza todos os indicadores exigidos por [[SRS#RF-32 — Resultado do simulado|RF-32]]: acertos, erros, precisão, tempo total e médio derivados, desempenho por disciplina/assunto/subassunto/dificuldade, questões erradas e explicações.
2. Quando houver múltiplas tentativas para o mesmo simulado, o sistema apresenta a comparação entre elas (evolução de acertos, precisão, tempo total/médio e mudanças de acerto/erro por questão — [[SRS#RF-33 — Comparação de tentativas|RF-33]]).

### UC-20 — Excluir simulado ou tentativa
1. O usuário solicita excluir uma tentativa individual ([[SRS#RF-49 — Exclusão de tentativa|RF-49]]) ou um simulado inteiro.
2. O sistema move o item (e, no caso de simulado, suas tentativas ativas com o mesmo `TrashBatchId` — [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas|DS-06]]) para a lixeira ([[SRS#RF-138 — Lixeira|RF-138]]).
3. O sistema emite `AttemptTrashed` para que as estatísticas e pontos fracos desconsiderem imediatamente os dados na lixeira ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]]).
~~~~

- [x] **Step 2: Verificar os 10 casos de uso (`UC-11` a `UC-20`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\simulados-tentativas.md" -Pattern "^### UC-(1[1-9]|20) — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `10`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/simulados-tentativas.md
git commit -m "docs: add use cases UC-11 to UC-20 for simulations and attempts"
```

---

### Task 3: Criar o Modelo de Domínio Tático de Simulados e Tentativas

**Files:**
- Create: `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-simulados-tentativas.md`, `simulados-tentativas.md`, `modelo-dominio-questoes.md`, `context-map.md`.
- Produces:
  - Arquivo `modelo-dominio-simulados`;
  - Agregados `Simulation` e `Attempt`;
  - Value objects `SelectionCriteria`, `CorrectionTiming`, `AttemptStatus`, `QuestionSnapshot`, `QuestionResponse`, `UserAnswer`, `AnswerEvaluation`, `OpenAnswerEvaluation`, `AnswerRevision`, `AttemptResult`, `AttemptComparison`;
  - Invariantes `S-01`..`S-06` e `A-01`..`A-12`;
  - Serviços `QuestionSelectionService`, `ObjectiveAnswerEvaluator`, `AttemptScoringService`, `AttemptComparisonService`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Modelo de Domínio Tático: Simulados e Tentativas (BC-02)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Avaliação: Simulados e Tentativas (`BC-02`)**, implementando os casos de uso de [[simulados-tentativas]] e as decisões de [[decisoes-simulados-tentativas]].

## 2. Mapa de Agregados e Entidades

```mermaid
classDiagram
    class Simulation {
        <<Aggregate Root>>
        +SimulationId id
        +String title
        +SimulationMode mode
        +List~QuestionId~ questionIds
        +SelectionCriteria criteria
        +CorrectionTiming correctionTiming
        +DateTime createdAt
        +LifecycleState lifecycle
    }

    class Attempt {
        <<Aggregate Root>>
        +AttemptId id
        +SimulationId simulationId
        +AttemptStatus status
        +Int currentQuestionIndex
        +List~QuestionResponse~ responses
        +AttemptResult result
        +DateTime startedAt
        +DateTime pausedAt
        +DateTime completedAt
        +LifecycleState lifecycle
    }

    class QuestionResponse {
        <<Entity Interna>>
        +QuestionId questionId
        +QuestionSnapshot snapshot
        +UserAnswer currentAnswer
        +AnswerEvaluation evaluation
        +Int elapsedSeconds
        +DateTime answeredAt
        +List~AnswerRevision~ revisions
    }

    class AnswerRevision {
        <<Value Object>>
        +UserAnswer previousAnswer
        +UserAnswer newAnswer
        +Boolean previousIsCorrect
        +Boolean newIsCorrect
        +DateTime amendedAt
    }

    class AttemptResult {
        <<Value Object>>
        +Int totalQuestions
        +Int correctCount
        +Int wrongCount
        +Int unansweredCount
        +Float accuracyPercent
        +Int totalElapsedSeconds
        +Float averageSecondsPerQuestion
        +Map~DisciplineId,DimensionScore~ byDiscipline
        +Map~SubjectId,DimensionScore~ bySubject
        +Map~SubtopicId,DimensionScore~ bySubtopic
        +Map~DifficultyLevel,DimensionScore~ byDifficulty
    }

    Attempt --> Simulation : simulationId
    Attempt *-- "1..*" QuestionResponse
    QuestionResponse *-- "0..*" AnswerRevision
    Attempt *-- "0..1" AttemptResult
```

## 3. Agregado `Simulation`

### 3.1 Estrutura e Value Objects

| Atributo / VO | Tipo / Campos | Regras |
|---|---|---|
| `id` | `SimulationId` | Identificador único e imutável. |
| `title` | texto | Não vazio após `trim`. |
| `mode` | `'manual' \| 'criteria'` | Modo de criação ([[SRS#RF-15 — Criação de simulados\|RF-15]]). |
| `questionIds` | `QuestionId[]` | Lista ordenada, sem duplicatas, mínimo de 1 questão. |
| `criteria` | `SelectionCriteria \| null` | Obrigatório quando `mode == 'criteria'`; `null` quando `manual`. |
| `correctionTiming` | `'after_each_question' \| 'on_finish'` | Momento configurável da correção ([[SRS#RF-24 — Correção configurável\|RF-24]]). |
| `lifecycle` | `LifecycleState` | `Active` ou `Trashed { trashedAt, batchId }`. |

**`SelectionCriteria`** ([[SRS#RF-17 — Seleção automática|RF-17]] a [[SRS#RF-20 — Mistura de assuntos|RF-20]]):
- `desiredCount: number` (inteiro >= 1);
- `allowMixedDisciplines: boolean`;
- `allowMixedSubjects: boolean`;
- `targetNodes: KnowledgeNodeRef[]`;
- `difficulties: DifficultyLevel[]`;
- `onlyUnanswered: boolean`;
- `previouslyWrong: boolean`;
- `weakPointsOnly: boolean`;
- `randomize: boolean`;
- `seed?: string`.

### 3.2 Invariantes do Simulado (`S-01` a `S-06`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `S-01` | `title` não vazio e `questionIds` contém ao menos 1 questão sem IDs repetidos. | `Simulation` | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-16 — Seleção manual\|RF-16]] |
| `S-02` | Só questões `Approved` e `Active` podem compor um novo simulado. | `QuestionSelectionService` / Porta de `BC-01` | [[SRS#RN-06 — Questões geradas\|RN-06]], `Q-11` |
| `S-03` | Se `allowMixedDisciplines == false`, todas as questões selecionadas pertencem à mesma Disciplina. | `QuestionSelectionService` | [[SRS#RF-19 — Mistura de disciplinas\|RF-19]], [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática\|DS-05]] |
| `S-04` | Se `allowMixedSubjects == false`, todas as questões selecionadas pertencem ao mesmo Assunto. | `QuestionSelectionService` | [[SRS#RF-20 — Mistura de assuntos\|RF-20]], [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática\|DS-05]] |
| `S-05` | Se `mode == 'criteria'`, `criteria` é não nulo e `desiredCount >= 1`. | `Simulation` | [[SRS#RF-17 — Seleção automática\|RF-17]] |
| `S-06` | Mover um `Simulation` para a lixeira move em cascata todas as suas `Attempt`s `Active` com o mesmo `TrashBatchId`. | `SimulationTrashPolicy` | [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas\|DS-06]] |

## 4. Agregado `Attempt`

### 4.1 Máquina de Estados da Tentativa

```mermaid
stateDiagram-v2
    [*] --> InProgress : startAttempt
    InProgress --> Paused : pause
    Paused --> InProgress : resume
    InProgress --> Completed : complete
    Completed --> Completed : amendAnswerAfterCompletion / reviewOpenEvaluation
    InProgress --> Trashed : moveToTrash
    Paused --> Trashed : moveToTrash
    Completed --> Trashed : moveToTrash
    Trashed --> [*] : exclusão permanente
```

### 4.2 Estrutura de `QuestionResponse`, `UserAnswer` e `AnswerEvaluation`

Cada `QuestionResponse` vincula o `QuestionSnapshot` (com `effectiveNodes: KnowledgeNodeRef[]` conforme [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]]) à resposta e avaliação:

- **`UserAnswer`** (união discriminada compatível com `snapshot.type`):
  - `SingleChoiceAnswer { selectedOptionId: string }`
  - `MultipleChoiceAnswer { selectedOptionIds: Set<string> }`
  - `TrueFalseAnswer { value: boolean }`
  - `OpenEndedAnswer { text: string }`
- **`AnswerEvaluation`**:
  - `ObjectiveEvaluation { kind: 'objective', isCorrect: boolean, evaluatedAt: Timestamp }`
  - `OpenAnswerEvaluation { kind: 'open', isCorrect: boolean, scoreRatio: number, feedback: string, evaluatedBy: 'ai' | 'user', aiModel: string | null, reviewStatus: 'pending_review' | 'accepted' | 'rejected' | 'edited_by_user', evaluatedAt: Timestamp }`

### 4.3 Comportamentos de `Attempt`

| Comando | Pré-condição | Efeito |
|---|---|---|
| `startAttempt(simulation, snapshots)` | `simulation` está `Active`; `snapshots` não vazio. | Cria `Attempt` em `InProgress`, inicializa `responses` com `elapsedSeconds = 0`, `currentAnswer = null`, `revisions = []`. |
| `navigateTo(index)` | `InProgress` e `0 <= index < responses.length`. | Atualiza `currentQuestionIndex` ([[SRS#RF-23 — Navegação\|RF-23]]). |
| `recordAnswer(questionId, answer, elapsedDelta)` | `InProgress`; `answer.type == snapshot.type`; `elapsedDelta >= 0`. | Atualiza `currentAnswer`, soma `elapsedDelta` em `elapsedSeconds`, atualiza `answeredAt`. Não cria `AnswerRevision` ([[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[decisoes-simulados-tentativas#DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision\|DS-03]]). |
| `recordTimeSpent(questionId, elapsedDelta)` | `InProgress` e `elapsedDelta >= 0`. | Acumula tempo mesmo quando o usuário lê a questão sem responder ([[SRS#RF-52 — Tempo por questão\|RF-52]]). |
| `pause(pausedAt)` | `InProgress`. | Muda `status` para `Paused`, registra `pausedAt` ([[SRS#RF-21 — Pausar simulado\|RF-21]]). |
| `resume()` | `Paused`. | Muda `status` para `InProgress`, limpa `pausedAt` ([[SRS#RF-22 — Retomar simulado\|RF-22]]). |
| `complete(openEvaluations, completedAt)` | `InProgress`. | Avalia todas as respostas objetivas e aplica `openEvaluations`; calcula `AttemptResult`; muda para `Completed`; emite `AttemptCompleted`. |
| `amendAnswerAfterCompletion(questionId, newAnswer, newEvaluation, amendedAt)` | `Completed` e `Active`. | Anexa `AnswerRevision { previousAnswer, newAnswer, previousIsCorrect, newIsCorrect, amendedAt }`, atualiza `currentAnswer` e `evaluation`, recalcula `AttemptResult` na própria tentativa e emite `AttemptAnswerAmended` ([[SRS#RN-03 — Alteração posterior\|RN-03]], [[SRS#RN-04 — Histórico de alteração\|RN-04]]). |
| `reviewOpenEvaluation(questionId, updatedEvaluation, reviewedAt)` | `Completed` e questão é `OpenEnded`. | Atualiza `OpenAnswerEvaluation` com a decisão do usuário ([[SRS#RF-75 — Revisão de correção\|RF-75]]); se `isCorrect` mudou, registra revisão e recalcula `AttemptResult`. |
| `moveToTrash(batchId)` / `restore()` | `Active` / `Trashed`. | Transiciona `lifecycle` e emite `AttemptTrashed` / `AttemptRestored`. |

### 4.4 Invariantes da Tentativa (`A-01` a `A-12`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `A-01` | Cada execução de um simulado gera um novo `AttemptId` sem sobrescrever tentativas existentes. | Fábrica `Attempt.startAttempt` | [[SRS#RN-01 — Independência das tentativas\|RN-01]], [[SRS#RN-02 — Histórico\|RN-02]] |
| `A-02` | Toda `QuestionResponse` contém um `QuestionSnapshot` completo e imutável. | `Attempt` | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot\|DS-02]] |
| `A-03` | O tipo de `UserAnswer` deve coincidir com `snapshot.type`, e IDs de opções selecionadas devem pertencer a `snapshot.options`. | `QuestionResponse` | [[SRS#RF-09 — Tipos de questão\|RF-09]] |
| `A-04` | `elapsedSeconds` é sempre um inteiro `>= 0` e nunca decresce. | `QuestionResponse` | [[SRS#RF-52 — Tempo por questão\|RF-52]] |
| `A-05` | Uma tentativa `Paused` não aceita respostas nem incremento de tempo até sofrer `resume()`. | `Attempt` | [[SRS#RF-21 — Pausar simulado\|RF-21]], [[SRS#RF-22 — Retomar simulado\|RF-22]] |
| `A-06` | Alterações de resposta antes de `Completed` não geram `AnswerRevision`. | `Attempt.recordAnswer` | [[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[decisoes-simulados-tentativas#DS-03 — Estrutura de Attempt, QuestionResponse e AnswerRevision\|DS-03]] |
| `A-07` | Toda alteração de resposta após `Completed` gera obrigatoriamente uma entrada em `revisions` com resposta anterior, nova resposta e timestamp. | `Attempt.amendAnswerAfterCompletion` | [[SRS#RF-27 — Histórico de alteração\|RF-27]], [[SRS#RN-04 — Histórico de alteração\|RN-04]] |
| `A-08` | Toda alteração pós-finalização recalcula o `AttemptResult` da tentativa original sem criar outra tentativa. | `Attempt` + `AttemptScoringService` | [[SRS#RF-28 — Recalcular tentativa\|RF-28]], [[SRS#RN-03 — Alteração posterior\|RN-03]] |
| `A-09` | Toda avaliação de resposta aberta realizada por IA (`evaluatedBy == 'ai'`) possui `aiModel` não vazio. | VO `OpenAnswerEvaluation` | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RN-05 — Resposta aberta\|RN-05]] |
| `A-10` | Em tentativa `Completed`, `totalElapsedSeconds == sum(responses.elapsedSeconds)` e `averageSecondsPerQuestion == totalElapsedSeconds / totalQuestions`. | `AttemptScoringService` | [[SRS#RF-32 — Resultado do simulado\|RF-32]] |
| `A-11` | Questões não respondidas ao finalizar contam como erro (`isCorrect = false`, `unansweredCount` registrado). | `AttemptScoringService` | [[SRS#RF-32 — Resultado do simulado\|RF-32]] |
| `A-12` | Tentativas `Trashed` não aceitam mutações de domínio e são ignoradas em comparações e estatísticas. | `Attempt` | [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas\|DS-06]] |

## 5. Serviços de Domínio e Contratos

```typescript
interface QuestionSelectionService {
  selectQuestions(
    criteria: SelectionCriteria,
    eligiblePool: EligibleQuestionSummary[],
    history: StudyHistorySnapshot
  ): QuestionId[];
}

interface ObjectiveAnswerEvaluator {
  evaluate(snapshot: QuestionSnapshot, answer: UserAnswer | null, now: Timestamp): ObjectiveEvaluation;
}

interface AttemptScoringService {
  calculateResult(responses: QuestionResponse[]): AttemptResult;
}

interface AttemptComparisonService {
  // RF-33: compara duas ou mais tentativas Completed do mesmo Simulation
  compare(attempts: Attempt[]): AttemptComparison;
}

type DimensionScore = {
  total: number;
  correct: number;
  wrong: number;
  accuracyPercent: number;
  averageSeconds: number;
};

type AttemptComparison = {
  simulationId: SimulationId;
  attemptIds: AttemptId[];
  accuracyDeltaPercent: number;
  totalTimeDeltaSeconds: number;
  perQuestionTransitions: {
    questionId: QuestionId;
    outcomesByAttempt: { attemptId: AttemptId; isCorrect: boolean; elapsedSeconds: number }[];
  }[];
};
```

## 6. Eventos de Domínio

| Evento | Emitido quando | Dados principais | Consumidores |
|---|---|---|---|
| `SimulationCreated` | Criação manual ou automática de `Simulation`. | `simulationId`, `mode`, `questionCount` | Sincronização (`BC-07`) |
| `AttemptStarted` | `Attempt.startAttempt()`. | `attemptId`, `simulationId`, `startedAt` | Sincronização (`BC-07`) |
| `AttemptPaused` / `AttemptResumed` | `pause()` / `resume()`. | `attemptId`, `timestamp` | Sincronização (`BC-07`) |
| `AttemptCompleted` | `complete()`. | `attemptId`, `simulationId`, `result`, `responses` | Desempenho (`BC-03`), Sincronização (`BC-07`) |
| `AttemptAnswerAmended` | `amendAnswerAfterCompletion()` ou `reviewOpenEvaluation()`. | `attemptId`, `questionId`, `revision`, `updatedResult` | Desempenho (`BC-03`), Sincronização (`BC-07`) |
| `AttemptTrashed` / `AttemptRestored` | Envio à lixeira ou restauração. | `attemptId`, `batchId` | Desempenho (`BC-03` — [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]]), Lixeira (`BC-06`), Sincronização (`BC-07`) |
~~~~

- [x] **Step 2: Verificar seções e invariantes (`S-01`..`S-06` e `A-01`..`A-12`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-simulados.md" -Pattern "\| `S-0[1-6]` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-simulados.md" -Pattern "\| `A-(0[1-9]|1[0-2])` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6` na primeira linha e `12` na segunda linha.

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-simulados.md
git commit -m "docs: add tactical domain model for simulations and attempts (BC-02)"
```

---

### Task 4: Validação cruzada de wikilinks de Simulados e Tentativas

**Files:**
- Read: `docs/StudyApp/decisions/decisoes-simulados-tentativas.md`, `docs/StudyApp/modeling/usecases/simulados-tentativas.md`, `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md`, `docs/StudyApp/requirements/SRS.md`.

**Interfaces:**
- Consumes: todos os artefatos das Tasks 1–3.
- Produces: confirmação de 0 wikilinks quebrados.

- [x] **Step 1: Executar verificador de wikilinks**

Run:
```powershell
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-organizacao-conhecimento' = 'docs\StudyApp\decisions\decisoes-organizacao-conhecimento.md'
  'decisoes-simulados-tentativas' = 'docs\StudyApp\decisions\decisoes-simulados-tentativas.md'
  'modelo-dominio-questoes' = 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
  'modelo-dominio-simulados' = 'docs\StudyApp\modeling\domain\modelo-dominio-simulados.md'
  'simulados-tentativas' = 'docs\StudyApp\modeling\usecases\simulados-tentativas.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\decisions\decisoes-simulados-tentativas.md', 'docs\StudyApp\modeling\usecases\simulados-tentativas.md', 'docs\StudyApp\modeling\domain\modelo-dominio-simulados.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: `links quebrados: 0`

- [x] **Step 2: Corrigir e commitar se houver algum link quebrado** (0 links quebrados detectados)

Se `links quebrados` for maior que `0`, ajustar o heading no link e commitar com `git commit -m "docs: fix broken wikilinks in simulations modeling documents"`.
