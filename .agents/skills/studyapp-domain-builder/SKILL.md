---
name: studyapp-domain-builder
description: Guides agents and developers through a strict Test-Driven Development (TDD) cycle for implementing pure domain models, aggregates, value objects, domain events, repository ports, and application use cases with UnitOfWork transactional coordination in StudyApp. Use when creating or modifying core business logic, enforcing domain invariants, or adding application services.
---

# StudyApp Domain Builder

Este guia estabelece o procedimento operacional e o ciclo **TDD (Test-Driven Development)** obrigatório para projetar, codificar e refatorar agregados, entidades, value objects, portas e casos de uso no StudyApp, em estrita conformidade com a Arquitetura Hexagonal e o Tactical DDD.

---

## 1. Princípios e Guardrails Arquiteturais Inegociáveis

Antes de escrever qualquer linha de código em `app/src/domain/` ou `app/src/application/`, os seguintes guardrails devem ser memorizados:

```mermaid
flowchart TD
    subgraph UI["Apresentação (React / Zustand)"]
        UIComp["Componentes & Telas"]
        ZustandStore["Zustand Stores"]
    end

    subgraph AppLayer["Aplicação (Use Cases)"]
        UseCase["UseCase / ApplicationService"]
        UoWPort["UnitOfWork Port"]
        EventBus["InProcessEventBus"]
    end

    subgraph DomainLayer["Domínio Puro (TypeScript Puro)"]
        Agg["AggregateRoot & Entities"]
        VO["Value Objects"]
        Events["Domain Events"]
        RepoPort["Repository Ports (Interfaces)"]
    end

    subgraph InfraLayer["Infraestrutura & Tauri"]
        SQLiteRepo["SQLite Rusqlite / SQLCipher Repos"]
        TauriIPC["Tauri IPC Commands"]
    end

    UIComp --> ZustandStore
    ZustandStore --> UseCase
    UseCase --> DomainLayer
    UseCase --> UoWPort
    UoWPort -.->|Implementa| SQLiteRepo
    SQLiteRepo -.->|Implementa| RepoPort
    TauriIPC --> UseCase
    UseCase -->|Apenas após commit bem-sucedido| EventBus
```

### Os 4 Hard Gates do Domínio:
1. **Pureza Absoluta de `app/src/domain/`:**
   * É estritamente **PROIBIDO** importar: `tauri`, `@tauri-apps/api`, `react`, `react-dom`, `zustand`, `sqlite`, `rusqlite`, `fetch`, `axios`, Google Gemini SDK ou qualquer biblioteca que faça I/O.
   * O domínio contém apenas: Agregados, Entidades, Value Objects imutáveis, Eventos de Domínio, Exceções de Domínio e Portas abstratas (`interface`).
2. **Controle Transacional Explícito via `UnitOfWork`:**
   * Toda mutação de escrita é executada sob o escopo atômico de uma transação gerenciada pela porta `UnitOfWork` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`).
3. **Despacho de Eventos Exclusivamente Pós-Commit:**
   * Os Agregados acumulam eventos internamente durante sua mutação (`aggregate.addDomainEvent(...)`).
   * O `ApplicationService` dispara os eventos no `InProcessEventBus` **somente após** o `UnitOfWork.commit()` ser concluído com sucesso. Em caso de `rollback()`, nenhum evento é emitido.
4. **Imutabilidade Histórica:**
   * Questões em tentativas ativas ou finalizadas são congeladas como `QuestionSnapshot` imutável. Edições futuras na questão original nunca afetam tentativas passadas.
   * Qualquer alteração de resposta pós-finalização de simulado deve ser registrada em `AnswerRevision`.

---

## 2. O Ciclo TDD em 5 Fases

```
[1. Spec & Invariants] ──> [2. RED: Unit Tests] ──> [3. GREEN: Pure Domain] ──> [4. Use Case & UoW] ──> [5. REFACTOR & Infra]
```

### Fase 1: Identificação de Especificação e Invariantes
1. Identifique o Bounded Context (`BC-01` a `BC-08`) e os arquivos de especificação correspondentes usando a skill `studyapp-spec-navigator`.
2. Liste os **Invariantes de Domínio** que devem ser garantidos (ex.: `K-01..K-07`, `Q-01..Q-11`, `S-01..S-06`, `A-01..A-12`, etc.).
3. Identifique o Caso de Uso formal (`UC-xx`) e a Decisão arquitetural de suporte (`D-xx`, `DS-xx`, etc.).

---

### Fase 2: RED — Escrever Testes Unitários de Domínio Puro
Crie os arquivos de teste em `app/src/domain/<context>/__tests__/<aggregate>.spec.ts`.
Os testes de domínio devem testar regras puras de negócio na memória, sem levantar banco SQLite, mocks de Tauri ou chamadas assíncronas externas.

```typescript
// Exemplo: app/src/domain/simulation/__tests__/simulation.spec.ts
import { describe, it, expect } from 'vitest';
import { Simulation } from '../simulation';
import { DomainException } from '../../shared/domain-exception';
import { SimulationCreatedEvent } from '../events/simulation-created.event';

describe('Simulation Aggregate Root (BC-02)', () => {
  it('deve criar um simulado válido com título e questões (Invariante S-01)', () => {
    const simulation = Simulation.create({
      id: 'sim_123',
      title: 'Simulado Direito Constitucional',
      questionIds: ['q_01', 'q_02', 'q_03'],
      mode: 'manual',
    });

    expect(simulation.id).toBe('sim_123');
    expect(simulation.title).toBe('Simulado Direito Constitucional');
    expect(simulation.questionCount).toBe(3);
    
    // Verifica se o evento de domínio foi acumulado
    const events = simulation.getUncommittedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(SimulationCreatedEvent);
  });

  it('deve rejeitar título vazio com DomainException (Invariante S-01)', () => {
    expect(() => {
      Simulation.create({
        id: 'sim_124',
        title: '   ',
        questionIds: ['q_01'],
        mode: 'manual',
      });
    }).toThrow(DomainException);
  });

  it('deve rejeitar lista de questões vazia ou com duplicatas (Invariante S-01)', () => {
    expect(() => {
      Simulation.create({
        id: 'sim_125',
        title: 'Simulado Inválido',
        questionIds: [],
        mode: 'manual',
      });
    }).toThrow(DomainException);

    expect(() => {
      Simulation.create({
        id: 'sim_126',
        title: 'Simulado com Duplicatas',
        questionIds: ['q_01', 'q_01'],
        mode: 'manual',
      });
    }).toThrow(DomainException);
  });
});
```

Execute o teste e confirme o status **RED** (falha esperada por ausência da implementação):
```powershell
cd app && pnpm test simulation.spec.ts
```

---

### Fase 3: GREEN — Implementar o Modelo de Domínio Puro
Implemente o Agregado, Entidades e Value Objects em `app/src/domain/<context>/`.

#### Padrão de Aggregate Root Base:
```typescript
// app/src/domain/shared/aggregate-root.ts
import { DomainEvent } from './domain-event';

export abstract class AggregateRoot<TId> {
  protected readonly _id: TId;
  private readonly _uncommittedEvents: DomainEvent[] = [];

  protected constructor(id: TId) {
    this._id = id;
  }

  get id(): TId {
    return this._id;
  }

  protected addDomainEvent(event: DomainEvent): void {
    this._uncommittedEvents.push(event);
  }

  public getUncommittedEvents(): readonly DomainEvent[] {
    return [...this._uncommittedEvents];
  }

  public clearEvents(): void {
    this._uncommittedEvents.length = 0;
  }
}
```

#### Implementação do Agregado com Validação de Invariantes:
```typescript
// app/src/domain/simulation/simulation.ts
import { AggregateRoot } from '../shared/aggregate-root';
import { DomainException } from '../shared/domain-exception';
import { SimulationCreatedEvent } from './events/simulation-created.event';

export interface CreateSimulationProps {
  id: string;
  title: string;
  questionIds: string[];
  mode: 'manual' | 'criteria';
}

export class Simulation extends AggregateRoot<string> {
  private _title: string;
  private _questionIds: string[];
  private _mode: 'manual' | 'criteria';

  private constructor(props: CreateSimulationProps) {
    super(props.id);
    this._title = props.title;
    this._questionIds = props.questionIds;
    this._mode = props.mode;
  }

  public static create(props: CreateSimulationProps): Simulation {
    // Invariante S-01: title não vazio
    if (!props.title || props.title.trim().length === 0) {
      throw new DomainException('S-01: Título do simulado não pode ser vazio.');
    }

    // Invariante S-01: questionIds contém ao menos 1 questão sem IDs repetidos
    if (!props.questionIds || props.questionIds.length === 0) {
      throw new DomainException('S-01: Simulado deve conter ao menos uma questão.');
    }

    const uniqueQuestions = new Set(props.questionIds);
    if (uniqueQuestions.size !== props.questionIds.length) {
      throw new DomainException('S-01: Simulado não pode conter questões duplicadas.');
    }

    const simulation = new Simulation({
      id: props.id,
      title: props.title.trim(),
      questionIds: [...props.questionIds],
      mode: props.mode,
    });

    simulation.addDomainEvent(new SimulationCreatedEvent(simulation.id, simulation._questionIds));
    return simulation;
  }

  get title(): string {
    return this._title;
  }

  get questionCount(): number {
    return this._questionIds.length;
  }

  get questionIds(): readonly string[] {
    return [...this._questionIds];
  }
}
```

Execute os testes novamente e confirme o status **GREEN**:
```powershell
cd app && pnpm test simulation.spec.ts
```

---

### Fase 4: Portas de Domínio e Caso de Uso Transacional

#### 1. Definir a Porta do Repositório (`domain/ports/`):
```typescript
// app/src/domain/simulation/ports/simulation-repository.port.ts
import { Simulation } from '../simulation';

export interface ISimulationRepository {
  findById(id: string): Promise<Simulation | null>;
  save(simulation: Simulation): Promise<void>;
  delete(id: string): Promise<void>;
}
```

#### 2. Definir a Porta do `UnitOfWork` (`domain/ports/`):
```typescript
// app/src/domain/shared/ports/unit-of-work.port.ts
export interface IUnitOfWork {
  executeTransaction<T>(work: () => Promise<T>): Promise<T>;
}
```

#### 3. Implementar o Caso de Uso em `application/usecases/`:
```typescript
// app/src/application/simulation/usecases/create-simulation.usecase.ts
import { Simulation } from '../../../domain/simulation/simulation';
import { ISimulationRepository } from '../../../domain/simulation/ports/simulation-repository.port';
import { IUnitOfWork } from '../../../domain/shared/ports/unit-of-work.port';
import { IEventBus } from '../../../domain/shared/ports/event-bus.port';

export interface CreateSimulationInput {
  title: string;
  questionIds: string[];
  mode: 'manual' | 'criteria';
}

export class CreateSimulationUseCase {
  constructor(
    private readonly simulationRepo: ISimulationRepository,
    private readonly unitOfWork: IUnitOfWork,
    private readonly eventBus: IEventBus
  ) {}

  public async execute(input: CreateSimulationInput): Promise<{ id: string }> {
    const id = crypto.randomUUID();

    const simulation = Simulation.create({
      id,
      title: input.title,
      questionIds: input.questionIds,
      mode: input.mode,
    });

    // Transação Atômica via UnitOfWork
    await this.unitOfWork.executeTransaction(async () => {
      await this.simulationRepo.save(simulation);
    });

    // Despacho de Eventos EXCLUSIVAMENTE pós-commit bem-sucedido
    const events = simulation.getUncommittedEvents();
    for (const event of events) {
      await this.eventBus.publish(event);
    }
    simulation.clearEvents();

    return { id: simulation.id };
  }
}
```

---

### Fase 5: REFACTOR e Adaptação de Infraestrutura
1. Implemente o repositório concreto em `app/src/infrastructure/persistence/sqlite/` mapeando a entidade de domínio para as tabelas SQLite correspondentes (`simulations`).
2. Garanta que o mapeamento respeite o rastreamento de sincronização (`updated_at`, `sync_revision`, `sync_content_hash`).
3. Conecte o comando IPC Tauri em `app/src-tauri/src/commands/` caso o caso de uso seja exposto para a ponte Rust.

---

## 3. Checklist de Validação do Domínio

Antes de abrir pull request ou submeter alterações de domínio, responda à lista de verificação:

- [ ] **Pureza das dependências:** `app/src/domain/` possui zero imports de Tauri, React, Zustand, SQLite ou APIs de rede?
- [ ] **Invariantes cobertos por teste:** Cada invariante do agregado possui pelo menos um teste unitário de sucesso e um teste de rejeição com `DomainException`?
- [ ] **Eventos acumulados:** As mutações chamam `addDomainEvent()` e os eventos permanecem na memória até serem limpos?
- [ ] **Transação atômica:** O caso de uso envolve as escritas em `unitOfWork.executeTransaction()`?
- [ ] **Pós-commit:** Os eventos só são enviados para o `eventBus` **após** a conclusão bem-sucedida da transação?
- [ ] **Velocidade dos testes:** Todos os testes unitários do domínio rodam em menos de 1 segundo?
