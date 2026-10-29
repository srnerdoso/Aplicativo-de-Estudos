export class Result<T, E = Error> {
  public readonly isSuccess: boolean;
  public readonly isFailure: boolean;
  private readonly _value?: T;
  private readonly _error?: E;

  private constructor(isSuccess: boolean, error?: E, value?: T) {
    this.isSuccess = isSuccess;
    this.isFailure = !isSuccess;
    this._error = error;
    this._value = value;
    Object.freeze(this);
  }

  public getValue(): T {
    if (this.isFailure) {
      throw new Error('Cannot get the value of a failure result. Check isSuccess before accessing value.');
    }
    return this._value as T;
  }

  public getError(): E {
    if (this.isSuccess) {
      throw new Error('Cannot get the error of a successful result. Check isFailure before accessing error.');
    }
    return this._error as E;
  }

  public static ok<U, F = Error>(value: U): Result<U, F> {
    return new Result<U, F>(true, undefined, value);
  }

  public static fail<U = void, F = Error>(error: F): Result<U, F> {
    return new Result<U, F>(false, error, undefined);
  }

  public static combine(results: Result<unknown, unknown>[]): Result<void, unknown> {
    for (const result of results) {
      if (result.isFailure) {
        return Result.fail(result.getError());
      }
    }
    return Result.ok(undefined);
  }
}
