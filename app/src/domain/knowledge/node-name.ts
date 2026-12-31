import { KnowledgeDomainError } from "./knowledge-errors";

export const MAX_NODE_NAME_LENGTH = 120;

export const DISALLOWED_NODE_NAME_CHARS = /[\p{Cc}\p{Cf}\u2800]/u;

export function normalizeNodeName(raw: string): string {
  return raw.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase();
}

export class NodeName {
  public readonly value: string;
  public readonly normalized: string;

  private constructor(value: string) {
    this.value = value;
    this.normalized = normalizeNodeName(value);
  }

  public static create(raw: string): NodeName {
    if (DISALLOWED_NODE_NAME_CHARS.test(raw)) {
      throw new KnowledgeDomainError(
        "INVALID_NODE_NAME",
        "Node name cannot contain control or invisible format characters.",
      );
    }
    const sanitized = raw.trim().normalize("NFC").replace(/\s+/g, " ");
    if (sanitized.length === 0) {
      throw new KnowledgeDomainError(
        "EMPTY_NODE_NAME",
        "Node name cannot be empty.",
      );
    }
    if ([...sanitized].length > MAX_NODE_NAME_LENGTH) {
      throw new KnowledgeDomainError(
        "NODE_NAME_TOO_LONG",
        `Node name cannot exceed ${MAX_NODE_NAME_LENGTH} characters.`,
      );
    }
    return new NodeName(sanitized);
  }

  public equalsIgnoreCase(other: NodeName): boolean {
    return this.normalized === other.normalized;
  }

  public toString(): string {
    return this.value;
  }
}
