import { invoke } from '@tauri-apps/api/core';
import { ISqliteConnection } from '../repositories/ISqliteConnection';

export type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function normalizeParams(params?: unknown[]): unknown[] {
  if (!params) {
    return [];
  }
  return params.map((param) => (param === undefined ? null : param));
}

function normalizeError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  return new Error(typeof err === 'string' ? err : String(err));
}

export class TauriSqliteConnection implements ISqliteConnection {
  constructor(private readonly invokeFn: TauriInvokeFn = invoke) {}

  public async execute(
    sql: string,
    params?: unknown[],
    txId?: string | null
  ): Promise<number> {
    try {
      return await this.invokeFn<number>('db_execute', {
        txId: txId ?? null,
        sql,
        params: normalizeParams(params),
      });
    } catch (err) {
      throw normalizeError(err);
    }
  }

  public async query<T>(
    sql: string,
    params?: unknown[],
    txId?: string | null
  ): Promise<T[]> {
    try {
      return await this.invokeFn<T[]>('db_query', {
        txId: txId ?? null,
        sql,
        params: normalizeParams(params),
      });
    } catch (err) {
      throw normalizeError(err);
    }
  }
}
