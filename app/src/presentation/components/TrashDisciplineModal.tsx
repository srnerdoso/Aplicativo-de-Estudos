import { useEffect } from "react";
import { TranslationKey } from "../i18n/pt-br";
import { t } from "../i18n/t";
import { CloseIcon, ShieldIcon } from "./Icons";
import { Button } from "./ui/Button";
import { ErrorBanner } from "./ui/ErrorBanner";

interface TrashDisciplineModalProps {
  readonly disciplineName: string;
  readonly isSubmitting: boolean;
  readonly bannerError: TranslationKey | null;
  readonly onConfirm: () => Promise<boolean>;
  readonly onClose: () => void;
}

export function TrashDisciplineModal({
  disciplineName,
  isSubmitting,
  bannerError,
  onConfirm,
  onClose,
}: TrashDisciplineModalProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  const handleConfirm = async () => {
    if (isSubmitting) {
      return;
    }
    const ok = await onConfirm();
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
        className="w-full max-w-[460px] bg-bg-elevated border border-border-strong border-t-[length:var(--bar-width)] border-t-danger rounded-sm overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-discipline-title"
      >
        <div className="flex items-start justify-between gap-3 px-[22px] pt-5 pb-3">
          <h2
            id="trash-discipline-title"
            className="font-serif text-[22px] font-medium leading-[1.2] m-0 text-text-primary"
          >
            {t("disciplines.trashModal.title")}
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

        <div className="px-[22px] pt-1 pb-5 flex flex-col gap-[14px]">
          {bannerError ? <ErrorBanner message={t(bannerError)} /> : null}

          <p className="m-0 text-[14px] text-text-secondary">
            {t("disciplines.trashModal.descriptionPrefix")}{" "}
            <strong className="text-text-primary font-semibold">
              {disciplineName}
            </strong>
          </p>

          <div
            className="flex items-start gap-[10px] px-[14px] py-3 bg-accent-structural-tint border border-accent-structural border-l-[length:var(--bar-width)] border-l-accent-structural rounded-sm text-text-primary text-[13px] leading-[1.45]"
            role="note"
          >
            <span className="text-accent-structural inline-flex mt-[1px] shrink-0">
              <ShieldIcon size={18} />
            </span>
            <span>{t("disciplines.trashModal.callout")}</span>
          </div>
        </div>

        <div className="flex flex-col-reverse items-stretch gap-[10px] px-[22px] py-[14px] border-t border-border-hairline bg-bg-surface md:flex-row md:items-center md:justify-end">
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t("disciplines.trashModal.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={handleConfirm}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t("disciplines.trashModal.confirming")
              : t("disciplines.trashModal.confirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}
