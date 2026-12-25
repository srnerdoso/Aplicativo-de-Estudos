import React, { useEffect, useRef, useState } from "react";
import { TranslationKey } from "../i18n/pt-br";
import { t } from "../i18n/t";
import { CloseIcon, AlertIcon } from "./Icons";

interface DisciplineFormModalProps {
  readonly mode: "create" | "rename";
  readonly initialName?: string;
  readonly isSubmitting: boolean;
  readonly fieldError: TranslationKey | null;
  readonly bannerError: TranslationKey | null;
  readonly onSubmit: (rawName: string) => Promise<boolean>;
  readonly onClose: () => void;
  readonly onClearError: () => void;
}

export function DisciplineFormModal({
  mode,
  initialName = "",
  isSubmitting,
  fieldError,
  bannerError,
  onSubmit,
  onClose,
  onClearError,
}: DisciplineFormModalProps) {
  const [name, setName] = useState(initialName);
  const [prevKey, setPrevKey] = useState(`${mode}:${initialName}`);
  const inputRef = useRef<HTMLInputElement>(null);

  const currentKey = `${mode}:${initialName}`;
  if (prevKey !== currentKey) {
    setPrevKey(currentKey);
    setName(initialName);
  }

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  const trimmedEmpty = name.trim().length === 0;
  const title =
    mode === "create"
      ? t("disciplines.form.createTitle")
      : t("disciplines.form.renameTitle");
  const submitLabel = isSubmitting
    ? t("disciplines.form.saving")
    : mode === "create"
      ? t("disciplines.form.submitCreate")
      : t("disciplines.form.submitRename");

  const handleFormSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (trimmedEmpty || isSubmitting) {
      return;
    }
    const ok = await onSubmit(name);
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="modal-card modal-card--structural"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discipline-form-title"
      >
        <div className="modal-header">
          <h2 id="discipline-form-title" className="modal-title">
            {title}
          </h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label={t("disciplines.form.closeAria")}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit}>
          <div className="modal-body">
            {bannerError ? (
              <div className="error-banner" role="alert">
                <div className="error-banner-body">
                  <span className="error-banner-icon">
                    <AlertIcon size={16} />
                  </span>
                  <span>{t(bannerError)}</span>
                </div>
              </div>
            ) : null}

            <div className="field-group">
              <label htmlFor="discipline-name-input" className="field-label">
                {t("disciplines.form.nameLabel")}
              </label>
              <input
                ref={inputRef}
                id="discipline-name-input"
                type="text"
                className={
                  fieldError
                    ? "field-input field-input--error"
                    : "field-input"
                }
                value={name}
                placeholder={t("disciplines.form.namePlaceholder")}
                disabled={isSubmitting}
                aria-invalid={fieldError !== null}
                aria-describedby={
                  fieldError ? "discipline-name-error" : undefined
                }
                onChange={(event) => {
                  setName(event.target.value);
                  if (fieldError) {
                    onClearError();
                  }
                }}
              />
              {fieldError ? (
                <p id="discipline-name-error" className="field-error" role="alert">
                  {t(fieldError)}
                </p>
              ) : null}
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t("disciplines.form.cancel")}
            </button>
            <button
              type="submit"
              className="btn btn-focal"
              disabled={trimmedEmpty || isSubmitting}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
