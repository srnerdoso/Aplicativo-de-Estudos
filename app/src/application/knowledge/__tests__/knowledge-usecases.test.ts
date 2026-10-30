import { describe, expect, it } from 'vitest';
import { InMemoryDisciplineRepository } from '../../../infrastructure/repositories/InMemoryDisciplineRepository';
import { InMemorySubjectRepository } from '../../../infrastructure/repositories/InMemorySubjectRepository';
import { InMemorySubtopicRepository } from '../../../infrastructure/repositories/InMemorySubtopicRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { KnowledgeApplicationService } from '../KnowledgeApplicationService';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import { DomainEvent } from '../../../domain/shared/DomainEvent';

describe('KnowledgeApplicationService Use Cases (UC-01, UC-02, UC-03, UC-09)', () => {
  const setup = () => {
    const eventBus = new InProcessEventBus();
    const discRepo = new InMemoryDisciplineRepository();
    const subjRepo = new InMemorySubjectRepository();
    const subtopicRepo = new InMemorySubtopicRepository();

    const uow = new InMemoryUnitOfWork(eventBus, [discRepo, subjRepo, subtopicRepo]);
    const service = new KnowledgeApplicationService(discRepo, subjRepo, subtopicRepo, uow);

    const receivedEvents: DomainEvent[] = [];
    eventBus.subscribe('DisciplineCreated', async (ev) => {
      receivedEvents.push(ev);
    });
    eventBus.subscribe('SubjectCreated', async (ev) => {
      receivedEvents.push(ev);
    });
    eventBus.subscribe('SubtopicCreated', async (ev) => {
      receivedEvents.push(ev);
    });

    return { service, discRepo, subjRepo, subtopicRepo, eventBus, uow, receivedEvents };
  };

  it('TC-KN-01: UC-01 creates discipline, saves to repository, dispatches event post-commit', async () => {
    const { service, discRepo, receivedEvents } = setup();

    const created = await service.createDiscipline({
      id: 'disc-dir-const',
      name: 'Direito Constitucional',
      description: 'Matéria jurídica fundamental',
    });

    expect(created.id).toBe('disc-dir-const');
    expect(created.name).toBe('Direito Constitucional');
    expect(created.lifecycleStatus).toBe('active');

    const inRepo = await discRepo.findById('disc-dir-const');
    expect(inRepo).not.toBeNull();
    expect(inRepo?.name).toBe('Direito Constitucional');

    // Post-commit event verified
    expect(receivedEvents.length).toBe(1);
    expect(receivedEvents[0].eventName).toBe('DisciplineCreated');
  });

  it('TC-KN-02: UC-01 rejects duplicate sibling discipline name (K-02 / K-08)', async () => {
    const { service } = setup();

    await service.createDiscipline({
      name: 'Direito Penal',
    });

    await expect(
      service.createDiscipline({
        name: 'direito penal', // case-insensitive collision
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-KN-03: UC-02 creates subject under existing discipline, rejects non-existent parent (K-02)', async () => {
    const { service } = setup();

    await service.createDiscipline({
      id: 'disc-med',
      name: 'Medicina',
    });

    const subj = await service.createSubject({
      id: 'subj-cardio',
      disciplineId: 'disc-med',
      name: 'Cardiologia',
    });

    expect(subj.id).toBe('subj-cardio');
    expect(subj.disciplineId).toBe('disc-med');

    // Rejects non-existent parent
    await expect(
      service.createSubject({
        id: 'subj-orphan',
        disciplineId: 'disc-inexistente',
        name: 'Tópico Órfão',
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-KN-04: UC-02 rejects circular prerequisite declarations between subjects (K-03)', async () => {
    const { service } = setup();

    await service.createDiscipline({ id: 'disc-ti', name: 'Tecnologia da Informação' });

    await service.createSubject({
      id: 'subj-prog',
      disciplineId: 'disc-ti',
      name: 'Programação Básica',
    });

    await service.createSubject({
      id: 'subj-algo',
      disciplineId: 'disc-ti',
      name: 'Algoritmos e Estruturas de Dados',
      prerequisiteIds: ['subj-prog'],
    });

    // Circularity: making subj-prog depend on subj-algo
    await expect(
      service.updateSubject({
        id: 'subj-prog',
        prerequisiteIds: ['subj-algo'],
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-KN-05: UC-03 enforces maximum subtopic depth <= 4 (K-06)', async () => {
    const { service } = setup();

    await service.createDiscipline({ id: 'disc-eng', name: 'Engenharia de Software' });
    await service.createSubject({ id: 'subj-ddd', disciplineId: 'disc-eng', name: 'Domain-Driven Design' });

    const l1 = await service.createSubtopic({ id: 'st-1', subjectId: 'subj-ddd', name: 'Nível 1' });
    expect(l1.depth).toBe(1);

    const l2 = await service.createSubtopic({ id: 'st-2', subjectId: 'subj-ddd', parentSubtopicId: 'st-1', name: 'Nível 2' });
    expect(l2.depth).toBe(2);

    const l3 = await service.createSubtopic({ id: 'st-3', subjectId: 'subj-ddd', parentSubtopicId: 'st-2', name: 'Nível 3' });
    expect(l3.depth).toBe(3);

    const l4 = await service.createSubtopic({ id: 'st-4', subjectId: 'subj-ddd', parentSubtopicId: 'st-3', name: 'Nível 4' });
    expect(l4.depth).toBe(4);

    // Depth 5 must be rejected (K-06)
    await expect(
      service.createSubtopic({
        id: 'st-5',
        subjectId: 'subj-ddd',
        parentSubtopicId: 'st-4',
        name: 'Nível 5 Proibido',
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-KN-06: UC-03 rejects cross-discipline prerequisites (K-07)', async () => {
    const { service } = setup();

    await service.createDiscipline({ id: 'disc-d1', name: 'Direito' });
    await service.createDiscipline({ id: 'disc-d2', name: 'Economia' });

    await service.createSubject({ id: 'subj-dir-1', disciplineId: 'disc-d1', name: 'Direito Econômico' });
    await service.createSubject({ id: 'subj-eco-1', disciplineId: 'disc-d2', name: 'Microeconomia' });

    await service.createSubtopic({ id: 'st-eco', subjectId: 'subj-eco-1', name: 'Oferta e Demanda' });

    // Subtopic in Direito trying to declare subtopic from Economia as prerequisite
    await expect(
      service.createSubtopic({
        id: 'st-dir',
        subjectId: 'subj-dir-1',
        name: 'Regulação de Mercados',
        prerequisiteIds: ['st-eco'],
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-KN-07: UC-09 computes topological sort of prerequisite DAG', async () => {
    const { service } = setup();

    await service.createDiscipline({ id: 'disc-math', name: 'Matemática' });
    await service.createSubject({ id: 's-calc1', disciplineId: 'disc-math', name: 'Cálculo 1' });
    await service.createSubject({
      id: 's-calc2',
      disciplineId: 'disc-math',
      name: 'Cálculo 2',
      prerequisiteIds: ['s-calc1'],
    });
    await service.createSubject({
      id: 's-calc3',
      disciplineId: 'disc-math',
      name: 'Cálculo 3',
      prerequisiteIds: ['s-calc2'],
    });

    const dag = await service.getKnowledgeTreeDag({ disciplineId: 'disc-math' });
    expect(dag.disciplines.length).toBe(1);
    expect(dag.subjects.length).toBe(3);

    // Topological order must sequence s-calc1 before s-calc2, and s-calc2 before s-calc3
    const calc1Rank = dag.topologicalOrder.find((n) => n.id === 's-calc1')?.topologicalRank ?? 0;
    const calc2Rank = dag.topologicalOrder.find((n) => n.id === 's-calc2')?.topologicalRank ?? 0;
    const calc3Rank = dag.topologicalOrder.find((n) => n.id === 's-calc3')?.topologicalRank ?? 0;

    expect(calc1Rank).toBeGreaterThan(0);
    expect(calc2Rank).toBeGreaterThan(calc1Rank);
    expect(calc3Rank).toBeGreaterThan(calc2Rank);
  });

  it('TC-KN-08: Transaction rollback on unexpected error leaves repositories untouched and emits zero events', async () => {
    const { service, discRepo, receivedEvents } = setup();

    const origSave = discRepo.save.bind(discRepo);
    discRepo.save = async (disc) => {
      await origSave(disc);
      throw new Error('Database disk error');
    };

    await expect(
      service.createDiscipline({ id: 'disc-rollback', name: 'Discipline Rollback' })
    ).rejects.toThrow('Database disk error');

    discRepo.save = origSave;

    // Repository was rolled back
    const found = await discRepo.findById('disc-rollback');
    expect(found).toBeNull();

    // Zero domain events were dispatched to bus
    expect(receivedEvents.length).toBe(0);
  });
});
