import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { LifecycleState } from '../../shared/LifecycleState';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Discipline } from '../../knowledge/Discipline';
import { KnowledgeHierarchyPolicy } from '../../knowledge/KnowledgeHierarchyPolicy';
import { Bibliography } from '../Bibliography';
import {
  ClassificationPolicy,
  KnowledgeNodeReader,
  KnowledgeNodeRef,
  KnowledgeNodeView,
} from '../ClassificationPolicy';
import { Question } from '../Question';
import { SingleChoiceContent } from '../QuestionContent';

describe('BC-01 Issue #57 Domain Requirements (TDD)', () => {
  const clock = new HybridLogicalClock('issue57-test');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'hash-57');
  const makeContent = () =>
    new SingleChoiceContent(
      [
        { id: 'A', text: 'Alternativa A' },
        { id: 'B', text: 'Alternativa B' },
      ],
      'A'
    );

  describe('RF-05 / UC-04: Question.createPublished without mandatory classification', () => {
    it('allows creating a published question with empty or omitted classifications', () => {
      const q1 = Question.createPublished({
        id: 'q-unclassified-1',
        statement: 'Questão publicada sem classificação explícita.',
        content: makeContent(),
        difficulty: 'medium',
        syncMetadata: makeSync(),
      });

      expect(q1.status).toBe('ACTIVE');
      expect(q1.classifications).toEqual([]);
      expect(q1.isEligibleForSimulation()).toBe(true);

      const q2 = Question.createPublished({
        id: 'q-unclassified-2',
        statement: 'Questão publicada com lista vazia.',
        content: makeContent(),
        difficulty: 'easy',
        classifications: [],
        syncMetadata: makeSync(),
      });

      expect(q2.status).toBe('ACTIVE');
      expect(q2.classifications).toEqual([]);
    });
  });

  describe('RF-13: Bibliography VO and Question.bibliography', () => {
    it('creates valid Bibliography with reference and optional page', () => {
      const b1 = new Bibliography({ reference: 'Constituição Federal de 1988' });
      expect(b1.reference).toBe('Constituição Federal de 1988');
      expect(b1.page).toBeUndefined();

      const b2 = new Bibliography({ reference: 'Hely Lopes Meirelles', page: 'p. 142' });
      expect(b2.reference).toBe('Hely Lopes Meirelles');
      expect(b2.page).toBe('p. 142');
    });

    it('rejects empty Bibliography reference', () => {
      expect(() => new Bibliography({ reference: '   ' })).toThrow(InvariantViolationException);
    });

    it('attaches and updates bibliography on Question', () => {
      const bib = new Bibliography({ reference: 'Maria Sylvia Di Pietro', page: '210' });
      const q = Question.createPublished({
        id: 'q-bib-1',
        statement: 'Enunciado com bibliografia.',
        content: makeContent(),
        difficulty: 'hard',
        bibliography: bib,
        syncMetadata: makeSync(),
      });

      expect(q.bibliography?.reference).toBe('Maria Sylvia Di Pietro');
      expect(q.bibliography?.page).toBe('210');

      const nextBib = new Bibliography({ reference: 'Celso Antônio Bandeira de Mello' });
      q.updateBibliography(nextBib, makeSync());
      expect(q.bibliography?.reference).toBe('Celso Antônio Bandeira de Mello');
      expect(q.bibliography?.page).toBeUndefined();

      q.updateBibliography(null, makeSync());
      expect(q.bibliography).toBeNull();
    });
  });

  describe('Difficulty source (user | ai)', () => {
    it('defaults difficultySource to user for manual questions and ai for ai_staged questions', () => {
      const manualQ = Question.createPublished({
        id: 'q-diff-1',
        statement: 'Questão manual.',
        content: makeContent(),
        difficulty: 'medium',
        originKind: 'manual',
        syncMetadata: makeSync(),
      });
      expect(manualQ.difficultySource).toBe('user');

      const aiQ = Question.createDraft({
        id: 'q-diff-2',
        statement: 'Questão gerada por IA.',
        content: makeContent(),
        difficulty: 'hard',
        originKind: 'ai_staged',
        syncMetadata: makeSync(),
      });
      expect(aiQ.difficultySource).toBe('ai');
    });

    it('allows explicit difficultySource and updates it via updateDifficulty', () => {
      const q = Question.createDraft({
        id: 'q-diff-3',
        statement: 'Questão com dificuldade atribuída por IA.',
        content: makeContent(),
        difficulty: 'easy',
        difficultySource: 'ai',
        syncMetadata: makeSync(),
      });
      expect(q.difficultySource).toBe('ai');

      q.updateDifficulty('hard', makeSync(), 'user');
      expect(q.difficultyLevel).toBe('HARD');
      expect(q.difficultySource).toBe('user');
    });
  });

  describe('Q-04: Question.reject(batchId)', () => {
    it('moves DRAFT question to trash keeping DRAFT status and emits QuestionRejected', () => {
      const q = Question.createDraft({
        id: 'q-draft-reject',
        statement: 'Rascunho gerado por IA para rejeitar.',
        content: makeContent(),
        difficulty: 'medium',
        originKind: 'ai_staged',
        syncMetadata: makeSync(),
      });
      q.pullDomainEvents();

      q.reject('batch-reject-1', makeSync());

      expect(q.status).toBe('DRAFT');
      expect(q.lifecycle.isTrashed()).toBe(true);
      expect(q.lifecycle.trashBatchId).toBe('batch-reject-1');

      const events = q.pullDomainEvents();
      expect(events.some((e) => e.eventName === 'QuestionRejected')).toBe(true);
    });

    it('rejects calling reject() on an already Approved/ACTIVE question with Q-04', () => {
      const q = Question.createPublished({
        id: 'q-active-reject',
        statement: 'Questão aprovada não pode ser rejeitada.',
        content: makeContent(),
        difficulty: 'medium',
        syncMetadata: makeSync(),
      });

      let caught: InvariantViolationException | null = null;
      try {
        q.reject('batch-reject-2', makeSync());
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).toBeInstanceOf(InvariantViolationException);
      expect(caught?.invariantId).toBe('Q-04');
    });
  });

  describe('Q-07, Q-08, Q-09: ClassificationPolicy', () => {
    const buildReader = (views: KnowledgeNodeView[]): KnowledgeNodeReader => {
      const map = new Map<string, KnowledgeNodeView>(
        views.map((v) => [`${v.ref.kind}:${v.ref.id}`, v])
      );
      return {
        find: (ref: KnowledgeNodeRef) => map.get(`${ref.kind}:${ref.id}`) ?? null,
        childrenOf: (ref: KnowledgeNodeRef) =>
          views.filter((v) => v.parent?.kind === ref.kind && v.parent?.id === ref.id),
        siblingsOf: (parent: KnowledgeNodeRef | null, kind) =>
          views.filter(
            (v) =>
              v.ref.kind === kind &&
              (parent === null
                ? v.parent === null
                : v.parent?.kind === parent.kind && v.parent?.id === parent.id)
          ),
      };
    };

    const discRef: KnowledgeNodeRef = { kind: 'discipline', id: 'disc-1' };
    const subjRef: KnowledgeNodeRef = { kind: 'subject', id: 'subj-1' };
    const subtopicRef: KnowledgeNodeRef = { kind: 'subtopic', id: 'sub-1' };
    const trashedSubjRef: KnowledgeNodeRef = { kind: 'subject', id: 'subj-trashed' };

    const views: KnowledgeNodeView[] = [
      { ref: discRef, parent: null, name: 'Direito', lifecycle: LifecycleState.active() },
      { ref: subjRef, parent: discRef, name: 'Constitucional', lifecycle: LifecycleState.active() },
      { ref: subtopicRef, parent: subjRef, name: 'Direitos Fundamentais', lifecycle: LifecycleState.active() },
      {
        ref: trashedSubjRef,
        parent: discRef,
        name: 'Assunto Excluído',
        lifecycle: LifecycleState.trashed('2026-11-25T10:00:00.000Z', 'batch-1'),
      },
    ];

    it('rejects redundant node + ancestor in classification (Q-07)', () => {
      const policy = new ClassificationPolicy(buildReader(views));

      let caught: InvariantViolationException | null = null;
      try {
        policy.validate([discRef, subtopicRef]);
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).toBeInstanceOf(InvariantViolationException);
      expect(caught?.invariantId).toBe('Q-07');
    });

    it('rejects non-existent or Trashed node during validate (Q-08)', () => {
      const policy = new ClassificationPolicy(buildReader(views));

      let caughtTrashed: InvariantViolationException | null = null;
      try {
        policy.validate([trashedSubjRef]);
      } catch (err) {
        caughtTrashed = err as InvariantViolationException;
      }
      expect(caughtTrashed).toBeInstanceOf(InvariantViolationException);
      expect(caughtTrashed?.invariantId).toBe('Q-08');

      let caughtMissing: InvariantViolationException | null = null;
      try {
        policy.validate([{ kind: 'discipline', id: 'does-not-exist' }]);
      } catch (err) {
        caughtMissing = err as InvariantViolationException;
      }
      expect(caughtMissing).toBeInstanceOf(InvariantViolationException);
      expect(caughtMissing?.invariantId).toBe('Q-08');
    });

    it('computes ancestorsOf and filters out Trashed nodes in effectiveNodes (Q-09)', () => {
      const policy = new ClassificationPolicy(buildReader(views));

      expect(policy.ancestorsOf(subtopicRef)).toEqual([subjRef, discRef]);
      expect(policy.effectiveNodes([subtopicRef, trashedSubjRef])).toEqual([subtopicRef]);
    });
  });

  describe('K-04: KnowledgeHierarchyPolicy.assertUniqueSiblingName uses invariant K-04', () => {
    it('throws InvariantViolationException with invariantId K-04 on duplicate sibling name', () => {
      const d1 = Discipline.create({
        id: 'disc-1',
        name: 'Direito Constitucional',
        syncMetadata: makeSync(),
      });

      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertUniqueSiblingName('direito constitucional', [d1]);
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).toBeInstanceOf(InvariantViolationException);
      expect(caught?.invariantId).toBe('K-04');
    });
  });
});
