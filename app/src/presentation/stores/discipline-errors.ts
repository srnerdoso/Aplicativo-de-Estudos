import { ApplicationError } from "../../application/shared/application-error";
import { KnowledgeDomainError } from "../../domain/knowledge";
import { TranslationKey } from "../i18n/pt-br";

const ERROR_CODE_TO_KEY: Readonly<Record<string, TranslationKey>> = {
  EMPTY_NODE_NAME: "errors.EMPTY_NODE_NAME",
  DUPLICATE_DISCIPLINE_NAME: "errors.DUPLICATE_DISCIPLINE_NAME",
  DISCIPLINE_NOT_FOUND: "errors.DISCIPLINE_NOT_FOUND",
  DISCIPLINE_NOT_ACTIVE: "errors.DISCIPLINE_NOT_ACTIVE",
  DISCIPLINE_NOT_TRASHED: "errors.DISCIPLINE_NOT_TRASHED",
  INVALID_LIFECYCLE_TRANSITION: "errors.INVALID_LIFECYCLE_TRANSITION",
};

export function validateDisciplineName(raw: string): TranslationKey | null {
  return raw.trim().length === 0 ? "errors.EMPTY_NODE_NAME" : null;
}

export function mapDisciplineErrorToKey(error: unknown): TranslationKey {
  if (
    error instanceof KnowledgeDomainError ||
    error instanceof ApplicationError
  ) {
    return ERROR_CODE_TO_KEY[error.code] ?? "errors.GENERIC";
  }

  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") {
      return ERROR_CODE_TO_KEY[code] ?? "errors.GENERIC";
    }
  }

  return "errors.GENERIC";
}
