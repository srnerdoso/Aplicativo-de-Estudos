import { KnowledgeDomainError } from "./knowledge-errors";

export class NodeName {
  public readonly value: string;
  public readonly normalized: string;

  private constructor(value: string) {
    this.value = value;
    this.normalized = value.normalize("NFC").toLowerCase();
  }

  public static create(raw: string): NodeName {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new KnowledgeDomainError(
        "EMPTY_NODE_NAME",
        "Node name cannot be empty.",
      );
    }
    return new NodeName(trimmed);
  }

  public equalsIgnoreCase(other: NodeName): boolean {
    return this.normalized === other.normalized;
  }

  public toString(): string {
    return this.value;
  }
}
