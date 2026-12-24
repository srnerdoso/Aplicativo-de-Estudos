export interface TransactionRunner<TContext> {
  execute<T>(work: (context: TContext) => Promise<T>): Promise<T>;
}

export interface IdGenerator {
  nextId(): string;
}

export interface Clock {
  nowIso(): string;
}
