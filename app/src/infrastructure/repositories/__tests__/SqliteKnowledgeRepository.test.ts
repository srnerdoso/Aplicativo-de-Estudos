import { describe, expect, it, vi } from 'vitest';
import { ISqliteConnection } from '../ISqliteConnection';
import { SqliteDisciplineRepository } from '../SqliteDisciplineRepository';
import { SqliteSubjectRepository } from '../SqliteSubjectRepository';
import { SqliteSubtopicRepository } from '../SqliteSubtopicRepository';
import { SqliteKnowledgeRepository } from '../SqliteKnowledgeRepository';

describe('SqliteKnowledgeRepository', () => {
  it('delegates hard deleteDiscipline, deleteSubject, and deleteSubtopic with txId to SQLite', async () => {
    const executed: Array<{ sql: string; params?: unknown[]; txId?: string | null }> = [];
    const conn: ISqliteConnection = {
      execute: vi.fn(async (sql, params, txId) => {
        executed.push({ sql, params, txId });
        return 1;
      }),
      query: vi.fn(async () => []),
    };

    const repo = new SqliteKnowledgeRepository(
      new SqliteDisciplineRepository(conn),
      new SqliteSubjectRepository(conn),
      new SqliteSubtopicRepository(conn),
    );

    await repo.deleteDiscipline('disc-1', 'tx-1');
    await repo.deleteSubject('subj-1', 'tx-2');
    await repo.deleteSubtopic('subt-1', 'tx-3');

    expect(executed).toEqual([
      { sql: 'DELETE FROM disciplines WHERE id = ?', params: ['disc-1'], txId: 'tx-1' },
      { sql: 'DELETE FROM subjects WHERE id = ?', params: ['subj-1'], txId: 'tx-2' },
      { sql: 'DELETE FROM subtopics WHERE id = ?', params: ['subt-1'], txId: 'tx-3' },
    ]);
  });
});
