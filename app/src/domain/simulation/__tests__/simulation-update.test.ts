import { describe, it, expect } from 'vitest';
import { Simulation } from '../Simulation';
import { SelectionCriteria } from '../SelectionCriteria';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { InvariantViolationException } from '../../shared/DomainException';
import { Attempt } from '../Attempt';
import { QuestionSnapshot } from '../../question/QuestionSnapshot';

function makeInitialSync(rev = '2026-04-01T10:00:00.000Z-0000-dev1'): SyncMetadata {
  return SyncMetadata.createInitial(rev, 'hash-initial', '2026-04-01T10:00:00.000Z');
}

function makeAdvancedSync(current: SyncMetadata, rev = '2026-04-01T11:00:00.000Z-0000-dev1'): SyncMetadata {
  return current.advance(rev, 'hash-updated', '2026-04-01T11:00:00.000Z');
}

describe('Simulation.update (Issue #47 — BC-02)', () => {
  it('updates title, description, questionIds, timeLimitSeconds, correctionTiming, advances SyncMetadata and emits SimulationUpdatedEvent', () => {
    const sync0 = makeInitialSync();
    const sim = Simulation.createManual({
      id: 'sim-1',
      title: 'Simulado Inicial',
      description: 'Desc 1',
      questionIds: ['q-1', 'q-2'],
      timeLimitSeconds: 600,
      correctionTiming: 'on_finish',
      syncMetadata: sync0,
      createdAt: '2026-04-01T10:00:00.000Z',
    });
    sim.clearDomainEvents();

    const sync1 = makeAdvancedSync(sim.syncMetadata);
    sim.update({
      title: '  Simulado Atualizado  ',
      description: 'Desc 2',
      questionIds: ['q-1', 'q-3', 'q-4'],
      timeLimitSeconds: 1200,
      correctionTiming: 'after_each_question',
      syncMetadata: sync1,
      updatedAt: '2026-04-01T11:00:00.000Z',
    });

    expect(sim.title).toBe('Simulado Atualizado');
    expect(sim.description).toBe('Desc 2');
    expect(sim.mode).toBe('manual');
    expect(sim.fixedQuestionIds).toEqual(['q-1', 'q-3', 'q-4']);
    expect(sim.timeLimitSeconds).toBe(1200);
    expect(sim.correctionTiming).toBe('after_each_question');
    expect(sim.syncMetadata.syncRevision).toBe(sync1.syncRevision);
    expect(sim.syncMetadata.syncBaseRevision).toBe(sync0.syncRevision);

    const events = sim.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].eventName).toBe('SimulationUpdatedEvent');
    expect((events[0] as any).payload).toEqual({
      simulationId: 'sim-1',
      title: 'Simulado Atualizado',
      mode: 'manual',
      questionCount: 3,
      updatedAt: '2026-04-01T11:00:00.000Z',
    });
  });

  it('allows switching from manual mode to criteria mode and vice versa', () => {
    const sim = Simulation.createManual({
      id: 'sim-2',
      title: 'Simulado Modo',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    const criteria = SelectionCriteria.create({
      nodeRefs: [KnowledgeNodeRef.forDiscipline('disc-1')],
      requestedCount: 5,
    });

    const sync1 = makeAdvancedSync(sim.syncMetadata, '2026-04-01T11:00:00.000Z-0000-dev1');
    sim.update({
      mode: 'criteria',
      criteria,
      questionIds: ['q-1', 'q-2'],
      timeLimitSeconds: null,
      syncMetadata: sync1,
    });

    expect(sim.mode).toBe('criteria');
    expect(sim.selectionCriteria?.requestedCount).toBe(5);
    expect(sim.fixedQuestionIds).toEqual(['q-1', 'q-2']);
    expect(sim.timeLimitSeconds).toBeNull();

    const sync2 = makeAdvancedSync(sim.syncMetadata, '2026-04-01T12:00:00.000Z-0000-dev1');
    sim.update({
      mode: 'manual',
      questionIds: ['q-9'],
      syncMetadata: sync2,
    });

    expect(sim.mode).toBe('manual');
    expect(sim.selectionCriteria).toBeNull();
    expect(sim.fixedQuestionIds).toEqual(['q-9']);
  });

  it('rejects empty or >100 char title (S-01)', () => {
    const sim = Simulation.createManual({
      id: 'sim-3',
      title: 'Valido',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    expect(() =>
      sim.update({
        title: '   ',
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);

    expect(() =>
      sim.update({
        title: 'a'.repeat(101),
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);
  });

  it('rejects manual mode with empty or duplicate questionIds (S-01 / S-02)', () => {
    const sim = Simulation.createManual({
      id: 'sim-4',
      title: 'Valido',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    expect(() =>
      sim.update({
        questionIds: [],
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);

    expect(() =>
      sim.update({
        questionIds: ['q-1', 'q-1'],
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);
  });

  it('rejects criteria mode without valid SelectionCriteria (S-05)', () => {
    const sim = Simulation.createManual({
      id: 'sim-5',
      title: 'Valido',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    expect(() =>
      sim.update({
        mode: 'criteria',
        criteria: null,
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);
  });

  it('rejects timeLimitSeconds <= 0 (S-04)', () => {
    const sim = Simulation.createManual({
      id: 'sim-6',
      title: 'Valido',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    expect(() =>
      sim.update({
        timeLimitSeconds: 0,
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);

    expect(() =>
      sim.update({
        timeLimitSeconds: -30,
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);
  });

  it('rejects updating a trashed simulation', () => {
    const sim = Simulation.createManual({
      id: 'sim-7',
      title: 'Lixeira',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });
    sim.moveToTrash('2026-04-01T10:30:00.000Z', 'batch-1');

    expect(() =>
      sim.update({
        title: 'Novo titulo',
        syncMetadata: makeAdvancedSync(sim.syncMetadata),
      })
    ).toThrow(InvariantViolationException);
  });

  it('preserves immutability of existing Attempts and QuestionSnapshots (Guardrail 4)', () => {
    const sim = Simulation.createManual({
      id: 'sim-8',
      title: 'Original',
      questionIds: ['q-1'],
      syncMetadata: makeInitialSync(),
    });

    const snapshot = QuestionSnapshot.create({
      questionId: 'q-1',
      version: 1,
      questionType: 'single_choice',
      statement: 'Enunciado congelado',
      statementFormat: 'PLAIN_TEXT',
      difficulty: 'MEDIUM',
      classifications: [{ disciplineId: 'disc-1', subjectId: null, subtopicId: null, isPrimary: true }],
      contentData: {
        options: [
          { id: 'opt-a', label: 'A', isCorrect: true },
          { id: 'opt-b', label: 'B', isCorrect: false },
        ],
      },
      explanation: 'Exp',
      capturedAt: '2026-04-01T10:00:00.000Z',
    });

    const attempt = Attempt.start({
      id: 'att-1',
      simulationId: sim.id,
      questions: [snapshot],
      syncMetadata: makeInitialSync(),
    });

    sim.update({
      title: 'Editado Depois',
      questionIds: ['q-2', 'q-3'],
      syncMetadata: makeAdvancedSync(sim.syncMetadata),
    });

    expect(attempt.responses.length).toBe(1);
    expect(attempt.responses[0].snapshot.statement).toBe('Enunciado congelado');
    expect(sim.fixedQuestionIds).toEqual(['q-2', 'q-3']);
  });
});
