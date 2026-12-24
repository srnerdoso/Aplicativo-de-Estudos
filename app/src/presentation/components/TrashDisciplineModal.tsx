import { useEffect } from "react";
import { t } from "../i18n/t";
import { CloseIcon, ShieldIcon } from "./Icons";

interface TrashDisciplineModalProps {
  readonly disciplineName: string;
  readonly isSubmitting: boolean;
  readonly onConfirm: () => Promise<boolean>;
  readonly onClose: () => void;
}

export function TrashDisciplineModal({
  disciplineName,
  isSubmitting,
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
    const ok = await onConfirm();
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trash-discipline-title"
      onClick={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="modal-card modal-card--danger"
        onClick={(event) => event.stopPropagation()}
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
