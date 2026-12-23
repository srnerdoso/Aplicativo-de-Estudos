import { KnowledgeDomainError } from "./knowledge-errors";

export class DisciplineId {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(raw: string): DisciplineId {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new KnowledgeDomainError(
        "INVALID_IDENTIFIER",
        "Discipline identifier cannot be empty.",
      );
    }
    return new DisciplineId(trimmed);
  }

  public equals(other: DisciplineId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
