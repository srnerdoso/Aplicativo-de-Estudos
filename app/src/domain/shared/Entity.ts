export abstract class Entity<TId = string> {
  public readonly id: TId;

  constructor(id: TId) {
    this.id = id;
  }

  public equals(other?: Entity<TId> | null): boolean {
    if (!other) {
      return false;
    }
    if (this.constructor !== other.constructor) {
      return false;
    }
    const candidate = this.id as unknown as { equals?: (other: unknown) => boolean };
    if (typeof candidate?.equals === 'function') {
      return candidate.equals(other.id);
    }
    return this.id === other.id;
  }
}
