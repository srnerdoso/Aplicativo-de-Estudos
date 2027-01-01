export const KNOWLEDGE_ERROR_CODES = [
  "INVALID_IDENTIFIER",
  "EMPTY_NODE_NAME",
  "INVALID_NODE_NAME",
  "NODE_NAME_TOO_LONG",
  "INVALID_LIFECYCLE_TRANSITION",
  "INVALID_TRASH_TIMESTAMP",
  "DUPLICATE_DISCIPLINE_NAME",
  "DISCIPLINE_NOT_ACTIVE",
  "DISCIPLINE_NOT_TRASHED",
  "DUPLICATE_SUBJECT_NAME",
  "SUBJECT_NOT_ACTIVE",
  "SUBJECT_NOT_TRASHED",
] as const;

export type KnowledgeErrorCode = (typeof KNOWLEDGE_ERROR_CODES)[number];

export class KnowledgeDomainError extends Error {
  public readonly code: KnowledgeErrorCode;

  public constructor(code: KnowledgeErrorCode, message: string) {
    super(message);
    this.name = "KnowledgeDomainError";
    this.code = code;
  }
}
