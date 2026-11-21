# Plano de Implementação — CRUD de Questões e Movimentação entre Disciplinas (`BC-01`)

**Objetivo:** Permitir na seção **Árvore de Conhecimento & Questões (`BC-01`)** criar novas questões manualmente (`UC-04`), visualizar/filtrar as questões existentes e movê-las entre disciplinas (`UC-09`), respeitando estritamente a pureza de domínio (Guardrail 1), atomicidade transacional via `UnitOfWork` (Guardrail 2), imutabilidade de `QuestionSnapshot` (Guardrail 4) e invariantes `Q-03`, `Q-06` e `Q-10`.

---

## Arquitetura por Camadas

1. **Domínio Puro (`app/src/domain/question/Question.ts` — Guardrail 1):**
   - Método `Question.reclassify(classifications, nextSync)`:
     - Garante `Q-10` (`assertNotTrashed('reclassify')`).
     - Se `_status === 'ACTIVE'`, garante `classifications.length > 0` (`Q-06`), presença de classificação primária (`Q-03`), no máximo uma classificação com `isPrimary === true`, e ausência de duplicatas exatas `(disciplineId, subjectId, subtopicId)`.
     - Atualiza `_classifications` e `_syncMetadata` sem jamais alterar `QuestionSnapshot` de tentativas já criadas (Guardrail 4).

2. **Aplicação (`app/src/application/question/QuestionApplicationService.ts` — Guardrail 2):**
   - `reclassifyQuestion({ questionId, classifications })` (`UC-09`): executa dentro de `uow.execute`, carrega questão, normaliza classificações, chama `question.reclassify`, persiste via `questionRepo.save(question, txId)` e coleta eventos via `uow.collectEventsFrom(question)`.
   - `moveQuestionToDiscipline({ questionId, disciplineId })`: valida `disciplineId` não vazio e delega para `reclassifyQuestion` com classificação primária na disciplina destino.

3. **Apresentação — Store (`app/src/presentation/stores/createCoreStudyStore.ts`):**
   - `createQuestion(input: QuestionCreationInput)`: cria questão via `questionApp.createQuestion(input)` e adiciona/atualiza em `state.questions`.
   - `moveQuestionToDiscipline(questionId, targetDisciplineId)`: chama `questionApp.moveQuestionToDiscipline` e substitui a questão atualizada em `state.questions`.
   - `state.questions` preserva todas as questões carregadas; filtragem por `selectedDisciplineId` ocorre na UI.

4. **Apresentação — UI (`app/src/presentation/components/KnowledgeQuestionsPanel.tsx` + `app/src/App.tsx`):**
   - **Seção 1 (Disciplinas):** criação de disciplina, filtro interativo por disciplina com contadores (`Todas`, cada disciplina e `Sem disciplina`).
   - **Seção 2 (Nova Questão — `UC-04`):** formulário acessível cobrindo `single_choice`, `multiple_choice`, `true_false`, `open_ended`, dificuldade (`easy`/`medium`/`hard`/`very_hard`), disciplina destino (ou rascunho se vazia), alternativas/gabarito e explicação.
   - **Seção 3 (Banco de Questões — `UC-08`/`UC-09`):** busca por enunciado, visualização de enunciado/alternativas/gabarito/badges e controle **"Mover para disciplina"** (`<select>` + botão **"Mover"**).
   - Contraste WCAG AAA no modo escuro em todos os `<select>` via design tokens explícitos.

---

## Execução Swarm + Code Review
- **Onda 1 (`kq-domain-store`, `gemini-4-neon-low`, `workspace: "share"`):** Domínio, Aplicação, Store + testes TDD.
- **Onda 2 (`kq-panel-ui`, `gemini-4-neon-low`, `workspace: "share"`):** `KnowledgeQuestionsPanel.tsx`, `App.tsx` + testes `renderToStaticMarkup`.
- **Fim de Ciclo (`code-reviewer-kq`, `gemini-4-neon-low`, `workspace: "inherit"`):** Auditoria de Guardrails 1/2/4, invariantes `Q-03`/`Q-06`/`Q-10`, acessibilidade e suíte Vitest completa.
