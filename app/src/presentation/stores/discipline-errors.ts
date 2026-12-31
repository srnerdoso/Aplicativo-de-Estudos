import { ApplicationError } from "../../application/shared/application-error";
import { KnowledgeDomainError } from "../../domain/knowledge";
import {
  DISALLOWED_NODE_NAME_CHARS,
  MAX_NODE_NAME_LENGTH,
} from "../../domain/knowledge/node-name";
import { TranslationKey } from "../i18n/pt-br";

const ERROR_CODE_TO_KEY: Readonly<Record<string, TranslationKey>> = {
  EMPTY_NODE_NAME: "errors.EMPTY_NODE_NAME",
  INVALID_NODE_NAME: "errors.INVALID_NODE_NAME",
  NODE_NAME_TOO_LONG: "errors.NODE_NAME_TOO_LONG",
  DUPLICATE_DISCIPLINE_NAME: "errors.DUPLICATE_DISCIPLINE_NAME",
  DISCIPLINE_NOT_FOUND: "errors.DISCIPLINE_NOT_FOUND",
  DISCIPLINE_NOT_ACTIVE: "errors.DISCIPLINE_NOT_ACTIVE",
  DISCIPLINE_NOT_TRASHED: "errors.DISCIPLINE_NOT_TRASHED",
  INVALID_LIFECYCLE_TRANSITION: "errors.INVALID_LIFECYCLE_TRANSITION",
};

export function validateDisciplineName(raw: string): TranslationKey | null {
  if (DISALLOWED_NODE_NAME_CHARS.test(raw)) {
    return "errors.INVALID_NODE_NAME";
  }

  const sanitized = raw.trim().normalize("NFC").replace(/\s+/g, " ");
  if (sanitized.length === 0) {
    return "errors.EMPTY_NODE_NAME";
  }

  if ([...sanitized].length > MAX_NODE_NAME_LENGTH) {
    return "errors.NODE_NAME_TOO_LONG";
  }

  return null;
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
