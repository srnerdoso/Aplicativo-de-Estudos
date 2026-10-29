export class DomainException extends Error {
  public readonly code: string;
  public readonly invariantId?: string;

  constructor(message: string, code: string = 'DOMAIN_ERROR', invariantId?: string) {
    super(message);
    this.name = 'DomainException';
    this.code = code;
    this.invariantId = invariantId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvariantViolationException extends DomainException {
  constructor(invariantId: string, message: string) {
    super(`[${invariantId}] ${message}`, `INVARIANT_${invariantId}_VIOLATION`, invariantId);
    this.name = 'InvariantViolationException';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
