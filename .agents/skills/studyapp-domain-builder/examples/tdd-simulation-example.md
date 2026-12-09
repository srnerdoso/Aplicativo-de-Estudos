# Exemplo Completo de TDD no StudyApp (`Simulation` — `BC-02`)

Templates de referência da skill `studyapp-domain-builder`.

---

## 1. Teste Unitário de Domínio (`app/src/domain/simulation/__tests__/simulation.spec.ts`)

```typescript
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

---

## 2. Aggregate Root Base (`app/src/domain/shared/aggregate-root.ts`)

```typescript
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

---

## 3. Agregado com Validação de Invariantes (`app/src/domain/simulation/simulation.ts`)

```typescript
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
    if (!props.title || props.title.trim().length === 0) {
      throw new DomainException('S-01: Título do simulado não pode ser vazio.');
    }
    if (!props.questionIds || props.questionIds.length === 0) {
      throw new DomainException('S-01: Simulado deve conter ao menos uma questão.');
    }
    if (new Set(props.questionIds).size !== props.questionIds.length) {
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

  get title(): string { return this._title; }
  get questionCount(): number { return this._questionIds.length; }
  get questionIds(): readonly string[] { return [...this._questionIds]; }
}
```

---

## 4. Portas e Caso de Uso Transacional

```typescript
// app/src/domain/simulation/ports/simulation-repository.port.ts
import { Simulation } from '../simulation';

export interface ISimulationRepository {
  findById(id: string): Promise<Simulation | null>;
  save(simulation: Simulation): Promise<void>;
  delete(id: string): Promise<void>;
}

// app/src/domain/shared/ports/unit-of-work.port.ts
export interface IUnitOfWork {
  executeTransaction<T>(work: () => Promise<T>): Promise<T>;
}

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
    const simulation = Simulation.create({
      id: crypto.randomUUID(),
      title: input.title,
      questionIds: input.questionIds,
      mode: input.mode,
    });

    await this.unitOfWork.executeTransaction(async () => {
      await this.simulationRepo.save(simulation);
    });

    for (const event of simulation.getUncommittedEvents()) {
      await this.eventBus.publish(event);
    }
    simulation.clearEvents();

    return { id: simulation.id };
  }
}
```
