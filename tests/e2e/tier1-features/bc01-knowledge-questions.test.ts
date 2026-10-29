/**
 * Tier 1: Feature Coverage - BC-01 Knowledge & Questions
 * Covers Features 16-20 from PROJECT.md in isolation.
 */

import { assertDeepEqual, assertEqual, assertFalse, assertRejectsInvariant, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 1: BC-01 Knowledge Tree & Questions', 1, (suite) => {
  suite.it(
    'T1-BC01-01',
    'Creates active discipline and validates retrieval',
    'BC-01 Knowledge Tree',
    async (ctx) => {
      const disc = await ctx.engine.createDiscipline({
        id: KNOWLEDGE_FIXTURES.disciplines.direitoAdm.id,
        name: KNOWLEDGE_FIXTURES.disciplines.direitoAdm.name,
        description: KNOWLEDGE_FIXTURES.disciplines.direitoAdm.description,
      });

      assertEqual(disc.id, 'disc-dir-adm');
      assertEqual(disc.name, 'Direito Administrativo');
      assertEqual(disc.lifecycleStatus, 'active');
    }
  );

  suite.it(
    'T1-BC01-02',
    'Creates subject attached to parent discipline with valid prerequisites',
    'BC-01 Knowledge Tree',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const subj1 = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);
      assertEqual(subj1.disciplineId, 'disc-dir-adm');

      const subj2 = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.contratosAdm);
      assertEqual(subj2.prerequisiteIds.length, 1);
      assertEqual(subj2.prerequisiteIds[0], 'subj-licitacoes-14133');
    }
  );

  suite.it(
    'T1-BC01-03',
    'Creates hierarchical subtopics adhering to depth constraints (depth <= 4)',
    'BC-01 Subtopic Depth (K-07)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);

      const sub1 = await ctx.engine.createSubtopic({
        id: 'sub-1',
        subjectId: 'subj-licitacoes-14133',
        name: 'Nível 1',
      });
      assertEqual(sub1.depth, 1);

      const sub2 = await ctx.engine.createSubtopic({
        id: 'sub-2',
        subjectId: 'subj-licitacoes-14133',
        parentSubtopicId: 'sub-1',
        name: 'Nível 2',
      });
      assertEqual(sub2.depth, 2);

      const sub3 = await ctx.engine.createSubtopic({
        id: 'sub-3',
        subjectId: 'subj-licitacoes-14133',
        parentSubtopicId: 'sub-2',
        name: 'Nível 3',
      });
      assertEqual(sub3.depth, 3);

      const sub4 = await ctx.engine.createSubtopic({
        id: 'sub-4',
        subjectId: 'subj-licitacoes-14133',
        parentSubtopicId: 'sub-3',
        name: 'Nível 4',
      });
      assertEqual(sub4.depth, 4);
    }
  );

  suite.it(
    'T1-BC01-04',
    'Creates polymorphic questions: single-choice, multiple-choice, and true/false',
    'BC-01 Question Polymorphism (Q-02..Q-04)',
    async (ctx) => {
      const qSingle = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      assertEqual(qSingle.kind, 'single_choice');
      assertEqual(qSingle.correctOptionId, 'opt-c');

      const qTf = await ctx.engine.createQuestion(QUESTION_FIXTURES.trueFalseCardioIC);
      assertEqual(qTf.kind, 'true_false');
      assertEqual(qTf.trueFalseValue, true);

      const qMulti = await ctx.engine.createQuestion(QUESTION_FIXTURES.multipleChoiceArritmias);
      assertEqual(qMulti.kind, 'multiple_choice');
      assertEqual(qMulti.correctOptionIds?.length, 2);
    }
  );

  suite.it(
    'T1-BC01-05',
    'Enforces thematic classification requirement for published questions (Q-06)',
    'BC-01 Classification Invariant (Q-06)',
    async (ctx) => {
      // Draft questions can have 0 classifications
      const draft = await ctx.engine.createQuestion({
        id: 'draft-q-1',
        difficulty: 'easy',
        kind: 'single_choice',
        statement: 'Rascunho de questão',
        options: [
          { id: 'a', text: 'Opção A' },
          { id: 'b', text: 'Opção B' },
        ],
        correctOptionId: 'a',
        classifications: [],
        isDraft: true,
      });
      assertTrue(draft.isDraft);

      // Published questions without classifications must throw Q-06
      await assertRejectsInvariant(
        ctx.engine.createQuestion({
          id: 'pub-q-invalid',
          difficulty: 'easy',
          kind: 'single_choice',
          statement: 'Questão publicada sem nós temáticos',
          options: [
            { id: 'a', text: 'Opção A' },
            { id: 'b', text: 'Opção B' },
          ],
          correctOptionId: 'a',
          classifications: [],
          isDraft: false,
        }),
        'Q-06'
      );
    }
  );

  suite.it(
    'T1-BC01-06',
    'Updates question and increments version while maintaining snapshot fidelity',
    'BC-01 Question Versioning & Snapshots',
    async (ctx) => {
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      assertEqual(q.version, 1);

      const snapshotV1 = q.toSnapshot();
      assertEqual(snapshotV1.version, 1);
      assertEqual(snapshotV1.statement, QUESTION_FIXTURES.singleChoiceLicitacao1.statement);

      const updated = await ctx.engine.updateQuestion(q.id, {
        statement: 'Enunciado revisado e aperfeiçoado da questão de licitações.',
      });
      assertEqual(updated.version, 2);
      assertEqual(snapshotV1.statement, QUESTION_FIXTURES.singleChoiceLicitacao1.statement);
    }
  );
});
