# Issue #25 — Tool e Skill de IA para Criação de Simulados (`StagedOperation` AI-05)

**Objetivo:** Adicionar a tool `create_draft_simulation` ao catálogo fechado `ToolExecutionGuard.ALLOWED_TOOLS` (`AI-06`), suportar `create_draft_simulation` em `StagedOperationKind` (`AI-05`), incluir uma skill built-in de criação de simulados em `BUILTIN_SKILLS_SEED` e materializar o simulado em `BC-02` via `UnitOfWork` após aprovação explícita do usuário.

## Escopo de Alterações
1. **`app/src/domain/ai/AiDomainModels.ts`**:
   - Adicionar `'create_draft_simulation'` em `ToolExecutionGuard.ALLOWED_TOOLS` (`AI-06`).
   - Adicionar `'create_draft_simulation'` em `StagedOperationKind` (`AI-05`).
2. **`app/src/application/ai/AiUseCases.ts`**:
   - Adicionar skill built-in `gerador-simulados` em `BUILTIN_SKILLS_SEED` com `allowedTools: ['search_questions', 'get_performance', 'create_draft_simulation']`.
   - Injetar callback/porta opcional para materialização de `create_draft_simulation` ao aprovar `StagedOperation` (exigindo aprovação explícita `AI-05`).
3. **`app/src/infrastructure/composition/CompositionRoot.ts`**:
   - Conectar a aprovação de `create_draft_simulation` ao `SimulationApplicationService` (`BC-02`) dentro de `UnitOfWork`.
4. **Testes**:
   - Testes unitários em `AiDomainModels.test.ts` e `AiUseCases.test.ts` validando `AI-05`, `AI-06`, seed da nova skill e criação real do simulado somente após aprovação do staging.

## Critérios de Aceitação
- `ToolExecutionGuard` permite `create_draft_simulation` e continua bloqueando tools não listadas.
- Skill built-in `gerador-simulados` aparece na aba Skills.
- Aprovar uma `StagedOperation` do tipo `create_draft_simulation` cria o simulado em `BC-02`.
- `cd app; pnpm test` passa 100%.
