export const APPLICATION_ERROR_CODES = [
  "DISCIPLINE_NOT_FOUND",
  "SUBJECT_NOT_FOUND",
] as const;

export type ApplicationErrorCode = (typeof APPLICATION_ERROR_CODES)[number];

export class ApplicationError extends Error {
  public readonly code: ApplicationErrorCode;

  public constructor(code: ApplicationErrorCode, message: string) {
    super(message);
    this.name = "ApplicationError";
    this.code = code;
  }
}
