import { KnowledgeDomainError } from "./knowledge-errors";

export class SubjectId {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(raw: string): SubjectId {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new KnowledgeDomainError(
        "INVALID_IDENTIFIER",
        "Subject identifier cannot be empty.",
      );
    }
    return new SubjectId(trimmed);
  }

  public equals(other: SubjectId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
