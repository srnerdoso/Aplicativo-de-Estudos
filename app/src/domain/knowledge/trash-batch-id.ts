import { KnowledgeDomainError } from "./knowledge-errors";

export class TrashBatchId {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(raw: string): TrashBatchId {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new KnowledgeDomainError(
        "INVALID_IDENTIFIER",
        "Trash batch identifier cannot be empty.",
      );
    }
    return new TrashBatchId(trimmed);
  }

  public equals(other: TrashBatchId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
