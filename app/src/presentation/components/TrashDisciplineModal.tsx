import { useEffect } from "react";
import { TranslationKey } from "../i18n/pt-br";
import { t } from "../i18n/t";
import { AlertIcon, CloseIcon, ShieldIcon } from "./Icons";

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
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="modal-card modal-card--danger"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-discipline-title"
      >
        <div className="modal-header">
          <h2 id="trash-discipline-title" className="modal-title">
            {t("disciplines.trashModal.title")}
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

          <p className="modal-copy">
            {t("disciplines.trashModal.descriptionPrefix")}{" "}
            <strong>{disciplineName}</strong>
          </p>

          <div className="callout-structural" role="note">
            <span className="callout-structural-icon">
              <ShieldIcon size={18} />
            </span>
            <span>{t("disciplines.trashModal.callout")}</span>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t("disciplines.trashModal.cancel")}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleConfirm}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t("disciplines.trashModal.confirming")
              : t("disciplines.trashModal.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
