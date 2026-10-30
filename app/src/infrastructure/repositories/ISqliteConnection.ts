export interface ISqliteConnection {
  execute(sql: string, params?: unknown[], txId?: string | null): Promise<number>;
  query<T>(sql: string, params?: unknown[], txId?: string | null): Promise<T[]>;
}
