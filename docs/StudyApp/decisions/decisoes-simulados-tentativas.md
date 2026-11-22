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

---

### DS-07 — Embaralhamento Padrão e Imutável de Alternativas

**Contexto:** Em simulados e prática avulsa, manter as alternativas de questões de múltipla escolha (`SingleChoice` e `MultipleChoice`) sempre na ordem de autoria induz viés de memorização espacial. Ao mesmo tempo, o histórico de tentativas deve permanecer imutável ([[SRS#RF-29 — Registro completo da tentativa|RF-29]], [[SRS#RN-01 — Independência das tentativas|RN-01]]) e alternativas como "Todas as anteriores" ou "Nenhuma das anteriores" precisam permanecer fixas em sua posição original.

**Decisão:**
- Ao iniciar uma `Attempt`, as alternativas de questões `SingleChoice` e `MultipleChoice` são embaralhadas por padrão via Fisher-Yates determinístico com PRNG puro alimentado pela semente `${attemptId}:${questionId}`, congelando `optionOrder` no `QuestionSnapshot` imutável.
- Alternativas marcadas com `pinned: true` permanecem exatamente em seu índice original enquanto apenas os slots não-`pinned` permutam.
- Questões marcadas com `shuffleLocked: true`, bem como questões `TrueFalse`, `AssertionReasoning` e `OpenEnded`, mantêm a ordem original intacta.
- A correção objetiva é 100% baseada em `optionId` (`correctOptionId` / `correctOptionIds`); rótulos visuais (`A`, `B`, `C`...) são derivados exclusivamente da posição exibida na UI e no contexto seguro de IA (`AntiSpoilerPolicy`).
- Snapshots legados sem `optionOrder` preservam `snapshot.options` originais sem reembaralhamento.
