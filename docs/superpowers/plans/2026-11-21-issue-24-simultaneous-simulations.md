# Issue #24 — Criação de Simulados na Interface e Suporte a Múltiplos Simulados Simultâneos

**Objetivo:** Permitir criar simulados diretamente na UI (`manual` e `criteria`) e suportar múltiplos simulados/tentativas simultâneos (pausar/alternar entre tentativas sem perder respostas), respeitando `S-01`..`S-06`, `A-01`..`A-12` e Guardrail 4 (`QuestionSnapshot` imutável).

## Escopo de Alterações
1. **Domínio & Aplicação (`BC-02`)**:
   - Verificar `SimulationUseCases.ts` e `SimulationDomainModels.ts` para garantir criação de simulados (`manual` e `criteria`), listagem de simulados e listagem de múltiplas tentativas `in_progress` / `paused` simultâneas sem sobrescrever tentativas ativas.
2. **Store (`app/src/presentation/stores/`)**:
   - Expor `simulations`, `activeAttempts` (lista de tentativas em andamento/pausadas), `createSimulation(...)`, `startAttempt(simulationId)` e `switchActiveAttempt(attemptId)`.
3. **Interface (`app/src/App.tsx` e/ou componente dedicado `SimulationCreatorModal.tsx` / `SimulationsPanel.tsx`)**:
   - Formulário para criar novo simulado (título, modo `manual`/`criteria`, `correctionTiming`, quantidade de questões, seleção de disciplina/questões).
   - Seletor/lista de tentativas simultâneas em andamento/pausadas permitindo alternar entre elas e iniciar novas tentativas.
4. **Testes**:
   - Testes unitários TDD cobrindo criação de simulado, invariantes `S-01`..`S-05`, múltiplas tentativas simultâneas e preservação de `QuestionSnapshot`.

## Critérios de Aceitação
- Usuário cria simulados pela interface e pode manter múltiplos simulados/tentativas simultâneos.
- Guardrails de domínio puro e imutabilidade de `QuestionSnapshot` preservados.
- `cd app; pnpm test` passa 100%.
