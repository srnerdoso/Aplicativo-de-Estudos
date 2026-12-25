import React, { useEffect, useRef, useState } from "react";
import { TranslationKey } from "../i18n/pt-br";
import { t } from "../i18n/t";
import { cn } from "../lib/cn";
import { CloseIcon } from "./Icons";
import { Button } from "./ui/Button";
import { ErrorBanner } from "./ui/ErrorBanner";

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
      className="fixed inset-0 bg-backdrop flex items-center justify-center p-4 z-100"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="w-full max-w-[460px] bg-bg-elevated border border-border-strong border-t-[length:var(--bar-width)] border-t-accent-structural rounded-sm overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discipline-form-title"
      >
        <div className="flex items-start justify-between gap-3 px-[22px] pt-5 pb-3">
          <h2
            id="discipline-form-title"
            className="font-serif text-[22px] font-medium leading-[1.2] m-0 text-text-primary"
          >
            {title}
          </h2>
          <button
            type="button"
            className="bg-transparent border border-transparent rounded-sm p-1 text-text-secondary cursor-pointer inline-flex hover:border-border-hairline hover:text-text-primary"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label={t("disciplines.form.closeAria")}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit}>
          <div className="px-[22px] pt-1 pb-5 flex flex-col gap-[14px]">
            {bannerError ? <ErrorBanner message={t(bannerError)} /> : null}

            <div className="flex flex-col gap-[6px]">
              <label
                htmlFor="discipline-name-input"
                className="text-[13px] font-medium text-text-primary"
              >
                {t("disciplines.form.nameLabel")}
              </label>
              <input
                ref={inputRef}
                id="discipline-name-input"
                type="text"
                className={cn(
                  "w-full h-[38px] px-3 border border-border-hairline rounded-sm bg-bg-primary text-text-primary text-[14px] focus:border-accent-structural focus-visible:outline-2 focus-visible:outline-accent-structural focus-visible:outline-offset-2",
                  fieldError && "border-danger",
                )}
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
                <p
                  id="discipline-name-error"
                  className="text-[12px] text-danger m-0"
                  role="alert"
                >
                  {t(fieldError)}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col-reverse items-stretch gap-[10px] px-[22px] py-[14px] border-t border-border-hairline bg-bg-surface md:flex-row md:items-center md:justify-end">
            <Button
              variant="ghost"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t("disciplines.form.cancel")}
            </Button>
            <Button
              type="submit"
              variant="focal"
              disabled={trimmedEmpty || isSubmitting}
            >
              {submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
