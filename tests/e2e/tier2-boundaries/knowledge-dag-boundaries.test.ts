/**
 * Tier 2: Boundary & Corner Cases - Knowledge Tree & DAG Prerequisites
 * Covers limits, DAG cycle detection, depth limits, and sibling collisions (K-01..K-07).
 */

import { assertRejectsInvariant } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';

defineSuite('Tier 2: Knowledge DAG & Hierarchical Boundaries', 2, (suite) => {
  suite.it(
    'T2-DAG-01',
    'Rejects discipline with empty or whitespace-only name (K-01)',
    'BC-01 Name Bounds (K-01)',
    async (ctx) => {
      await assertRejectsInvariant(
        ctx.engine.createDiscipline({ id: 'd-empty', name: '   ' }),
        'K-01'
      );
    }
  );

  suite.it(
    'T2-DAG-02',
    'Rejects discipline with name exceeding 160 characters (K-01)',
    'BC-01 Name Bounds (K-01)',
    async (ctx) => {
      const longName = 'A'.repeat(161);
      await assertRejectsInvariant(
        ctx.engine.createDiscipline({ id: 'd-long', name: longName }),
        'K-01'
      );
    }
  );

  suite.it(
    'T2-DAG-03',
    'Rejects sibling collision with case-insensitive matching (K-02)',
    'BC-01 Sibling Collision (K-02)',
    async (ctx) => {
      await ctx.engine.createDiscipline({ id: 'd-1', name: 'Direito Constitucional' });

      await assertRejectsInvariant(
        ctx.engine.createDiscipline({ id: 'd-2', name: 'DIREITO CONSTITUCIONAL' }),
        'K-02'
      );
    }
  );

  suite.it(
    'T2-DAG-04',
    'Rejects subject declaring itself as its own prerequisite (K-04)',
    'BC-01 Self-Referencing Prerequisite (K-04)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);

      await assertRejectsInvariant(
        ctx.engine.createSubject({
          id: 'subj-self-loop',
          disciplineId: 'disc-dir-adm',
          name: 'Auto-referência',
          prerequisiteIds: ['subj-self-loop'],
        }),
        'K-04'
      );
    }
  );

  suite.it(
    'T2-DAG-05',
    'Detects and rejects indirect cyclical prerequisite dependencies: A -> B -> C -> A (K-05)',
    'BC-01 Indirect DAG Cycle (K-05)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);

      // A has no prereq
      await ctx.engine.createSubject({
        id: 'subj-a',
        disciplineId: 'disc-dir-adm',
        name: 'Módulo A',
        prerequisiteIds: [],
      });

      // B requires A
      await ctx.engine.createSubject({
        id: 'subj-b',
        disciplineId: 'disc-dir-adm',
        name: 'Módulo B',
        prerequisiteIds: ['subj-a'],
      });

      // C requires B
      await ctx.engine.createSubject({
        id: 'subj-c',
        disciplineId: 'disc-dir-adm',
        name: 'Módulo C',
        prerequisiteIds: ['subj-b'],
      });

      // Re-configuring subject A to depend on C (closing indirect cycle A -> C -> B -> A)
      await assertRejectsInvariant(
        ctx.engine.createSubject({
          id: 'subj-a',
          disciplineId: 'disc-dir-adm',
          name: 'Módulo A com Ciclo',
          prerequisiteIds: ['subj-c'],
        }),
        'K-05'
      );
    }
  );

  suite.it(
    'T2-DAG-06',
    'Rejects subtopic exceeding maximum depth of 4 levels (depth = 5) (K-07)',
    'BC-01 Subtopic Max Depth (K-07)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);

      const s1 = await ctx.engine.createSubtopic({ id: 's-1', subjectId: 'subj-licitacoes-14133', name: 'L1' });
      const s2 = await ctx.engine.createSubtopic({ id: 's-2', subjectId: 'subj-licitacoes-14133', parentSubtopicId: s1.id, name: 'L2' });
      const s3 = await ctx.engine.createSubtopic({ id: 's-3', subjectId: 'subj-licitacoes-14133', parentSubtopicId: s2.id, name: 'L3' });
      const s4 = await ctx.engine.createSubtopic({ id: 's-4', subjectId: 'subj-licitacoes-14133', parentSubtopicId: s3.id, name: 'L4' });

      // Attempt level 5
      await assertRejectsInvariant(
        ctx.engine.createSubtopic({
          id: 's-5-invalid',
          subjectId: 'subj-licitacoes-14133',
          parentSubtopicId: s4.id,
          name: 'L5 Proibido',
        }),
        'K-07'
      );
    }
  );
});
