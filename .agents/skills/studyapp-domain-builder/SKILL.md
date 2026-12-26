---
name: studyapp-domain-builder
description: Guides agents and developers through a strict Test-Driven Development (TDD) cycle for implementing pure domain models, aggregates, value objects, domain events, repository ports, and application use cases with UnitOfWork transactional coordination in StudyApp. Use when creating or modifying core business logic, enforcing domain invariants, or adding application services.
---

# StudyApp Domain Builder

Procedimento operacional e ciclo **TDD (Test-Driven Development)** obrigatório para projetar, codificar e refatorar agregados, entidades, value objects, portas e casos de uso no StudyApp (Arquitetura Hexagonal + DDD Tático).

> [!NOTE]
> Os guardrails de pureza de domínio, `UnitOfWork`, eventos pós-commit e imutabilidade de snapshots estão definidos em `AGENTS.md`, `.agents/rules/architecture-and-ddd.md` e `.agents/rules/testing.md`.

---

## 1. O Ciclo TDD em 5 Fases

```text
[1. Spec & Invariants] ──> [2. RED: Unit Tests] ──> [3. GREEN: Pure Domain] ──> [4. Use Case & UoW] ──> [5. REFACTOR & Infra]
```

### Fase 1: Especificação e Invariantes
1. Se existir `docs/specs/<modulo>/<operacao>.md`, leia-o **primeiro** como contrato validado da operação (gerado via `studyapp-feature-spec`).
2. Identifique o Bounded Context (`BC-01`..`BC-08`) e consulte `studyapp-spec-navigator` como apoio ou quando ainda não houver spec da operação em `docs/specs/`.
3. Liste os **Invariantes de Domínio** aplicáveis, o Caso de Uso (`UC-xx`) e a Decisão formal (`D..DY`).

### Fase 2: RED — Testes Unitários de Domínio Puro
1. Verifique se já existe um arquivo de teste dono para o módulo antes de criar um novo; se não existir, crie em `app/src/domain/<context>/__tests__/<aggregate>.spec.ts`.
2. Use nomes descritivos de arquivos e casos de teste (`describe`/`it`) **desacoplados de IDs voláteis** (`RF-xx`, `UC-xx`, `K-xx`, `BC-xx`, `issue-xx`).
3. Teste regras puras em memória (sem SQLite, Tauri ou rede), cobrindo caminhos felizes, eventos acumulados (`getUncommittedEvents()`) e rejeições com `DomainException` para cada invariante; evite boilerplate trivial e asserts que testam apenas mocks.
4. Execute e confirme o status **RED**:
   ```powershell
   cd app; pnpm test <aggregate>.spec.ts
   ```

### Fase 3: GREEN — Modelo de Domínio Puro
1. Implemente Agregado (estendendo `AggregateRoot<TId>`), Entidades, Value Objects e Eventos em `app/src/domain/<context>/`.
2. Valide todos os invariantes antes de mutar ou instanciar estado; acumule eventos via `addDomainEvent(...)`.
3. Execute os testes e confirme o status **GREEN**.

### Fase 4: Portas de Domínio e Caso de Uso Transacional
1. Defina as interfaces de repositório em `app/src/domain/<context>/ports/` (usando `IUnitOfWork` e `IEventBus` de `domain/shared/ports/`).
2. Implemente o Caso de Uso em `app/src/application/<context>/usecases/`:
   * Envolva as escritas em `unitOfWork.executeTransaction(...)`.
   * Publique `getUncommittedEvents()` no `eventBus` **somente após** o commit bem-sucedido e chame `clearEvents()`.

### Fase 5: REFACTOR e Adaptação de Infraestrutura
1. Implemente o repositório concreto em `app/src/infrastructure/persistence/sqlite/` preservando colunas de sincronização (`updated_at`, `sync_revision`, `sync_content_hash`).
2. Exponha o comando IPC Tauri tipado em `app/src-tauri/src/commands/` quando aplicável.

---

## 2. Exemplos de Referência (Sob Demanda)

Para templates completos em TypeScript (`AggregateRoot`, `Simulation`, `simulation.spec.ts`, portas e `CreateSimulationUseCase`), consulte:
* [examples/tdd-simulation-example.md](./examples/tdd-simulation-example.md)

---

## 3. Checklist de Validação do Domínio

- [ ] **Pureza:** `app/src/domain/` tem zero imports de Tauri, React, Zustand, SQLite ou APIs de rede?
- [ ] **Invariantes testados:** Cada invariante possui ao menos um teste de sucesso e um de rejeição (`DomainException`) no arquivo dono existente?
- [ ] **Anti-redundância e nomes limpos:** Testes seguem `.agents/rules/testing.md` (sem duplicação, sem boilerplate trivial, sem asserts de mocks e sem IDs voláteis como `RF-xx`/`UC-xx`/`K-xx`/`BC-xx`/`issue-xx` nos nomes)?
- [ ] **Eventos acumulados:** Mutações chamam `addDomainEvent()` e os eventos permanecem em memória até serem limpos?
- [ ] **Transação atômica:** Escritas estão dentro de `unitOfWork.executeTransaction()`?
- [ ] **Pós-commit:** Eventos só são enviados ao `eventBus` **após** conclusão bem-sucedida da transação?
- [ ] **Velocidade:** Testes unitários de domínio rodam em menos de 1 segundo?
- [ ] **Spec sincronizada:** Se alguma regra de negócio mudou durante a implementação, `docs/specs/<modulo>/<operacao>.md` foi atualizada no mesmo PR?
