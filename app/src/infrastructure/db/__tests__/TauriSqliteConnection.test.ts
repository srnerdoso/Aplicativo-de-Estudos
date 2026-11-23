import { describe, it, expect, vi } from 'vitest';
import { TauriSqliteConnection, type TauriInvokeFn } from '../TauriSqliteConnection';

describe('TauriSqliteConnection', () => {
  describe('execute', () => {
    it('invokes db_execute with defaults when params and txId are omitted', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(1);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const affected = await connection.execute('DELETE FROM disciplines');

      expect(affected).toBe(1);
      expect(invokeFn).toHaveBeenCalledTimes(1);
      expect(invokeFn).toHaveBeenCalledWith('db_execute', {
        txId: null,
        sql: 'DELETE FROM disciplines',
        params: [],
      });
    });

    it('invokes db_execute with defaults when params and txId are explicitly undefined', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(2);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const affected = await connection.execute('UPDATE disciplines SET name = "X"', undefined, undefined);

      expect(affected).toBe(2);
      expect(invokeFn).toHaveBeenCalledWith('db_execute', {
        txId: null,
        sql: 'UPDATE disciplines SET name = "X"',
        params: [],
      });
    });

    it('forwards sql, params, and txId to db_execute', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(3);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const affected = await connection.execute(
        'INSERT INTO disciplines (id, name) VALUES (?1, ?2)',
        ['disc-1', 'Cardiologia'],
        'tx-123'
      );

      expect(affected).toBe(3);
      expect(invokeFn).toHaveBeenCalledWith('db_execute', {
        txId: 'tx-123',
        sql: 'INSERT INTO disciplines (id, name) VALUES (?1, ?2)',
        params: ['disc-1', 'Cardiologia'],
      });
    });

    it('normalizes undefined elements inside params to null', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(1);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await connection.execute(
        'INSERT INTO disciplines (id, name, description) VALUES (?1, ?2, ?3)',
        ['disc-1', undefined, null],
        'tx-1'
      );

      expect(invokeFn).toHaveBeenCalledWith('db_execute', {
        txId: 'tx-1',
        sql: 'INSERT INTO disciplines (id, name, description) VALUES (?1, ?2, ?3)',
        params: ['disc-1', null, null],
      });
    });

    it('returns 0 when zero rows are affected', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(0);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const affected = await connection.execute('DELETE FROM disciplines WHERE id = ?1', ['missing']);

      expect(affected).toBe(0);
    });

    it('wraps Rust IPC string errors into Error instances', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockRejectedValue('UNIQUE constraint failed: disciplines.id');
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await expect(connection.execute('INSERT INTO disciplines (id) VALUES (?1)', ['dup'])).rejects.toThrowError(
        new Error('UNIQUE constraint failed: disciplines.id')
      );
    });

    it('rethrows Error instances as-is', async () => {
      const originalError = new Error('IPC channel closed');
      const invokeFn = vi.fn<TauriInvokeFn>().mockRejectedValue(originalError);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await expect(connection.execute('SELECT 1')).rejects.toBe(originalError);
    });
  });

  describe('query', () => {
    it('invokes db_query with defaults when params and txId are omitted', async () => {
      const rows = [{ id: 'disc-1', name: 'Cardiologia' }];
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(rows);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const result = await connection.query<{ id: string; name: string }>('SELECT id, name FROM disciplines');

      expect(result).toEqual(rows);
      expect(invokeFn).toHaveBeenCalledTimes(1);
      expect(invokeFn).toHaveBeenCalledWith('db_query', {
        txId: null,
        sql: 'SELECT id, name FROM disciplines',
        params: [],
      });
    });

    it('forwards sql, params, and txId to db_query and returns typed rows', async () => {
      interface DisciplineRow {
        id: string;
        name: string;
      }
      const rows: DisciplineRow[] = [{ id: 'disc-2', name: 'Neurologia' }];
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue(rows);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const result = await connection.query<DisciplineRow>(
        'SELECT id, name FROM disciplines WHERE id = ?1',
        ['disc-2'],
        'tx-456'
      );

      expect(result).toEqual(rows);
      expect(invokeFn).toHaveBeenCalledWith('db_query', {
        txId: 'tx-456',
        sql: 'SELECT id, name FROM disciplines WHERE id = ?1',
        params: ['disc-2'],
      });
    });

    it('normalizes undefined elements inside params to null', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue([]);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await connection.query('SELECT * FROM disciplines WHERE name = ?1 AND description = ?2', [
        'Cardio',
        undefined,
      ]);

      expect(invokeFn).toHaveBeenCalledWith('db_query', {
        txId: null,
        sql: 'SELECT * FROM disciplines WHERE name = ?1 AND description = ?2',
        params: ['Cardio', null],
      });
    });

    it('returns empty array on empty result set', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue([]);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      const result = await connection.query('SELECT * FROM disciplines WHERE id = ?1', ['none']);

      expect(result).toEqual([]);
    });

    it('wraps Rust IPC string errors into Error instances', async () => {
      const invokeFn = vi.fn<TauriInvokeFn>().mockRejectedValue('no such table: unknown_table');
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await expect(connection.query('SELECT * FROM unknown_table')).rejects.toThrowError(
        new Error('no such table: unknown_table')
      );
    });

    it('rethrows Error instances as-is', async () => {
      const originalError = new Error('Connection lost');
      const invokeFn = vi.fn<TauriInvokeFn>().mockRejectedValue(originalError);
      const connection = new TauriSqliteConnection(invokeFn as unknown as TauriInvokeFn);

      await expect(connection.query('SELECT 1')).rejects.toBe(originalError);
    });
  });

  it('can be instantiated with default invokeFn', () => {
    const connection = new TauriSqliteConnection();
    expect(connection).toBeInstanceOf(TauriSqliteConnection);
  });
});
