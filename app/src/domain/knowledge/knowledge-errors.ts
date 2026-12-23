export type KnowledgeErrorCode =
  | "INVALID_IDENTIFIER"
  | "EMPTY_NODE_NAME"
  | "INVALID_LIFECYCLE_TRANSITION"
  | "INVALID_TRASH_TIMESTAMP"
  | "DUPLICATE_DISCIPLINE_NAME"
  | "DISCIPLINE_NOT_ACTIVE"
  | "DISCIPLINE_NOT_TRASHED";

export class KnowledgeDomainError extends Error {
  public readonly code: KnowledgeErrorCode;

  public constructor(code: KnowledgeErrorCode, message: string) {
    super(message);
    this.name = "KnowledgeDomainError";
    this.code = code;
  }
}
