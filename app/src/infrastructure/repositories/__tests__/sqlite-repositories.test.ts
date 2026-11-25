import { describe, expect, it } from 'vitest';
import { Discipline } from '../../../domain/knowledge/Discipline';
import { Subject } from '../../../domain/knowledge/Subject';
import { Subtopic } from '../../../domain/knowledge/Subtopic';
import { Question } from '../../../domain/question/Question';
import {
  AssertionReasoningContent,
  SingleChoiceContent,
} from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { Simulation } from '../../../domain/simulation/Simulation';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';
import { SqliteDisciplineRepository } from '../SqliteDisciplineRepository';
import { SqliteQuestionRepository } from '../SqliteQuestionRepository';
import { SqliteSubjectRepository } from '../SqliteSubjectRepository';
import { SqliteSubtopicRepository } from '../SqliteSubtopicRepository';
import { SqliteSimulationRepository } from '../simulation/SqliteSimulationRepository';

class MockSqliteConnection implements ISqliteConnection {
  public executedQueries: Array<{ sql: string; params?: unknown[]; txId?: string | null }> = [];
  public tables: {
    disciplines: Map<string, Record<string, unknown>>;
    subjects: Map<string, Record<string, unknown>>;
    subtopics: Map<string, Record<string, unknown>>;
    questions: Map<string, Record<string, unknown>>;
    question_classifications: Array<Record<string, unknown>>;
    simulations: Map<string, Record<string, unknown>>;
  } = {
    disciplines: new Map(),
    subjects: new Map(),
    subtopics: new Map(),
    questions: new Map(),
    question_classifications: [],
    simulations: new Map(),
  };

  public async execute(sql: string, params?: unknown[], txId?: string | null): Promise<number> {
    this.executedQueries.push({ sql: sql.trim(), params, txId });

    const trimmed = sql.trim().toUpperCase();
    if (trimmed.startsWith('INSERT INTO DISCIPLINES') && params) {
      const [
        id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ] = params as [string, string, string, number, string, string, string, string | null, string | null, string, string | null, string, string, string];
      this.tables.disciplines.set(id, {
        id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('INSERT INTO SUBJECTS') && params) {
      const [
        id, discipline_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ] = params as [string, string, string, string, number, string, string, string, string | null, string | null, string, string | null, string, string, string];
      this.tables.subjects.set(id, {
        id, discipline_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('INSERT INTO SUBTOPICS') && params) {
      const [
        id, subject_id, parent_subtopic_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ] = params as [string, string, string | null, string, string, number, string, string, string, string | null, string | null, string, string | null, string, string, string];
      this.tables.subtopics.set(id, {
        id, subject_id, parent_subtopic_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('INSERT INTO QUESTIONS') && params) {
      const [
        id, version, question_type, prompt, statement_format, difficulty, publication_status,
        origin_kind, content_json, explanation, tags_json, exact_fingerprint, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ] = params as [string, number, string, string, string, string, string, string, string, string, string, string, string, string | null, string | null, string, string | null, string, string, string];
      this.tables.questions.set(id, {
        id, version, question_type, prompt, statement_format, difficulty, publication_status,
        origin_kind, content_json, explanation, tags_json, exact_fingerprint, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('INSERT INTO SIMULATIONS') && params) {
      const [
        id, title, description, mode, selection_criteria_json,
        fixed_question_ids_json, time_limit_seconds, correction_timing, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ] = params as [string, string, string, string, string | null, string, number | null, string, string, string | null, string | null, string, string | null, string, string, string];
      this.tables.simulations.set(id, {
        id, title, description, mode, selection_criteria_json,
        fixed_question_ids_json, time_limit_seconds, correction_timing, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('DELETE FROM QUESTION_CLASSIFICATIONS') && params) {
      const qId = params[0] as string;
      this.tables.question_classifications = this.tables.question_classifications.filter(
        (qc) => qc.question_id !== qId
      );
      return 1;
    }

    if (trimmed.startsWith('INSERT OR IGNORE INTO QUESTION_CLASSIFICATIONS') && params) {
      const [question_id, node_id, created_at, sync_revision, sync_base_revision, sync_content_hash, updated_at] = params as unknown[];
      // Identify node_kind from query string
      let node_kind = 'discipline';
      if (sql.includes("'subtopic'")) node_kind = 'subtopic';
      else if (sql.includes("'subject'")) node_kind = 'subject';

      this.tables.question_classifications.push({
        question_id, node_kind, node_id, created_at, sync_revision, sync_base_revision, sync_content_hash, updated_at
      });
      return 1;
    }

    if (trimmed.startsWith('DELETE FROM DISCIPLINES') && params) {
      this.tables.disciplines.delete(params[0] as string);
      return 1;
    }

    return 1;
  }

  public async query<T>(sql: string, params?: unknown[], _txId?: string | null): Promise<T[]> {
    const trimmed = sql.trim().toUpperCase();

    if (trimmed.includes('FROM DISCIPLINES WHERE ID = ?') && params) {
      const found = this.tables.disciplines.get(params[0] as string);
      return found ? ([found] as unknown as T[]) : [];
    }

    if (trimmed.includes('FROM DISCIPLINES') && !trimmed.includes('WHERE ID = ?')) {
      return Array.from(this.tables.disciplines.values()) as unknown as T[];
    }

    if (trimmed.includes('FROM SUBJECTS WHERE ID = ?') && params) {
      const found = this.tables.subjects.get(params[0] as string);
      return found ? ([found] as unknown as T[]) : [];
    }

    if (trimmed.includes('FROM SUBJECTS WHERE DISCIPLINE_ID = ?') && params) {
      const discId = params[0] as string;
      const list = Array.from(this.tables.subjects.values()).filter((s) => s.discipline_id === discId);
      return list as unknown as T[];
    }

    if (trimmed.includes('FROM SUBTOPICS WHERE ID = ?') && params) {
      const found = this.tables.subtopics.get(params[0] as string);
      return found ? ([found] as unknown as T[]) : [];
    }

    if (trimmed.includes('FROM QUESTIONS WHERE ID = ?') && params) {
      const found = this.tables.questions.get(params[0] as string);
      return found ? ([found] as unknown as T[]) : [];
    }

    if (trimmed.includes('FROM QUESTIONS')) {
      return Array.from(this.tables.questions.values()) as unknown as T[];
    }

    if (trimmed.includes('FROM SIMULATIONS WHERE ID = ?') && params) {
      const found = this.tables.simulations.get(params[0] as string);
      return found ? ([found] as unknown as T[]) : [];
    }

    return [];
  }
}

describe('SQLite Repository Adapters (TC-SQL-01..05)', () => {
  const clock = new HybridLogicalClock('test-sqlite-dev');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'sqlite-hash');

  it('TC-SQL-01: SqliteDisciplineRepository saves and retrieves row matching V001 schema', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteDisciplineRepository(conn);

    const disc = Discipline.create({
      id: 'disc-sql-1',
      name: 'Direito Administrativo',
      code: 'DIR-ADM',
      orderIndex: 3,
      description: 'Descrição SQL',
      prerequisiteIds: ['disc-base'],
      syncMetadata: makeSync(),
    });

    await repo.save(disc);
    expect(conn.executedQueries.length).toBeGreaterThan(0);
    expect(conn.tables.disciplines.has('disc-sql-1')).toBe(true);

    const loaded = await repo.findById('disc-sql-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe('disc-sql-1');
    expect(loaded?.name).toBe('Direito Administrativo');
    expect(loaded?.code).toBe('DIR-ADM');
    expect(loaded?.orderIndex).toBe(3);
    expect(loaded?.prerequisiteIds).toEqual(['disc-base']);
  });

  it('TC-SQL-02: SqliteSubjectRepository persists discipline_id foreign key, code and orderIndex', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteSubjectRepository(conn);

    const subj = Subject.create({
      id: 'subj-sql-1',
      disciplineId: 'disc-sql-1',
      name: 'Licitações',
      code: 'LIC-01',
      orderIndex: 2,
      syncMetadata: makeSync(),
    });

    await repo.save(subj);
    expect(conn.tables.subjects.has('subj-sql-1')).toBe(true);

    const loaded = await repo.findById('subj-sql-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.disciplineId).toBe('disc-sql-1');
    expect(loaded?.name).toBe('Licitações');
    expect(loaded?.code).toBe('LIC-01');
    expect(loaded?.orderIndex).toBe(2);
  });

  it('TC-SQL-03: SqliteSubtopicRepository stores parent_subtopic_id, code and orderIndex', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteSubtopicRepository(conn);

    const subtopic = Subtopic.create({
      id: 'sub-sql-1',
      subjectId: 'subj-sql-1',
      parentSubtopicId: 'sub-parent',
      name: 'Contratação Direta',
      code: 'CD-01',
      orderIndex: 5,
      syncMetadata: makeSync(),
    });

    await repo.save(subtopic);
    expect(conn.tables.subtopics.has('sub-sql-1')).toBe(true);

    const loaded = await repo.findById('sub-sql-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.parentSubtopicId).toBe('sub-parent');
    expect(loaded?.name).toBe('Contratação Direta');
    expect(loaded?.code).toBe('CD-01');
    expect(loaded?.orderIndex).toBe(5);
  });

  it('TC-SQL-06: SqliteSimulationRepository preserves correction_timing (Issue #55)', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteSimulationRepository(conn);

    const sim = Simulation.createManual({
      id: 'sim-sql-timing',
      title: 'Simulado Feedback Imediato',
      questionIds: ['q-1', 'q-2'],
      correctionTiming: 'after_each_question',
      syncMetadata: makeSync(),
    });

    await repo.save(sim);
    const loaded = await repo.findById('sim-sql-timing');
    expect(loaded).not.toBeNull();
    expect(loaded?.correctionTiming).toBe('after_each_question');
  });

  it('TC-SQL-07: SqliteQuestionRepository persists assertion_reasoning natively with prompt, explanation and tags (Issue #55)', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteQuestionRepository(conn);

    const question = Question.createPublished({
      id: 'q-sql-ar-1',
      statement: 'Analise a asserção e a razão abaixo.',
      content: new AssertionReasoningContent(
        'A administração pública segue o princípio da legalidade.',
        'Só é permitido fazer o que a lei autoriza.',
        'BOTH_TRUE_REASON_EXPLAINS'
      ),
      difficulty: 'medium',
      explanation: 'Art. 37 da CF/88.',
      tags: ['constitucional', 'principios'],
      classifications: [
        new ThematicClassification({
          disciplineId: 'disc-sql-1',
          subjectId: 'subj-sql-1',
          subtopicId: null,
          isPrimary: true,
        }),
      ],
      syncMetadata: makeSync(),
    });

    await repo.save(question);
    expect(conn.tables.questions.get('q-sql-ar-1')?.question_type).toBe('assertion_reasoning');

    const loaded = await repo.findById('q-sql-ar-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.content.questionType).toBe('assertion_reasoning');
    expect(loaded?.statement).toBe('Analise a asserção e a razão abaixo.');
    expect(loaded?.explanation).toBe('Art. 37 da CF/88.');
    expect(loaded?.tags).toEqual(['constitucional', 'principios']);
  });

  it('TC-SQL-04: SqliteQuestionRepository persists polymorphic content_json and classifications', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteQuestionRepository(conn);

    const question = Question.createPublished({
      id: 'q-sql-1',
      statement: 'Qual é o critério do Pregão?',
      content: new SingleChoiceContent(
        [
          { id: '1', text: 'Menor Preço' },
          { id: '2', text: 'Melhor Técnica' },
        ],
        '1'
      ),
      difficulty: 'easy',
      classifications: [
        new ThematicClassification({
          disciplineId: 'disc-sql-1',
          subjectId: 'subj-sql-1',
          subtopicId: null,
          isPrimary: true,
        }),
      ],
      syncMetadata: makeSync(),
    });

    await repo.save(question);
    expect(conn.tables.questions.has('q-sql-1')).toBe(true);
    expect(conn.tables.question_classifications.length).toBeGreaterThan(0);

    const loaded = await repo.findById('q-sql-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe('q-sql-1');
    expect(loaded?.statement).toBe('Qual é o critério do Pregão?');
    expect(loaded?.kind).toBe('single_choice');
    expect(loaded?.correctOptionId).toBe('1');
    expect(loaded?.classifications.length).toBe(1);
    expect(loaded?.classifications[0].isPrimary).toBe(true);
  });

  it('TC-SQL-05: SqliteQuestionRepository persists pinned options and shuffleLocked flag', async () => {
    const conn = new MockSqliteConnection();
    const repo = new SqliteQuestionRepository(conn);

    const question = Question.createPublished({
      id: 'q-sql-shuffle-1',
      statement: 'Questão com pinned e shuffleLocked',
      content: new SingleChoiceContent(
        [
          { id: 'A', text: 'Primeira' },
          { id: 'B', text: 'Nenhuma das anteriores', pinned: true },
        ],
        'A',
        true
      ),
      difficulty: 'medium',
      classifications: [
        new ThematicClassification({
          disciplineId: 'disc-sql-1',
          subjectId: null,
          subtopicId: null,
          isPrimary: true,
        }),
      ],
      syncMetadata: makeSync(),
    });

    await repo.save(question);
    const loaded = await repo.findById('q-sql-shuffle-1');
    expect(loaded).not.toBeNull();
    const sc = loaded?.content as SingleChoiceContent;
    expect(sc.shuffleLocked).toBe(true);
    expect(sc.options[1].pinned).toBe(true);
  });
});
