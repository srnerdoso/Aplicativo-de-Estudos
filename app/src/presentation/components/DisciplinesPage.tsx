import { useCallback, useEffect, useState } from "react";
import { t } from "../i18n/t";
import { DisciplinesStore } from "../stores/disciplines-store";
import { DisciplineFormModal } from "./DisciplineFormModal";
import {
  AlertIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from "./Icons";
import { TrashDisciplineModal } from "./TrashDisciplineModal";

interface DisciplinesPageProps {
  readonly store: DisciplinesStore;
}

type ModalState =
  | { readonly kind: "closed" }
  | { readonly kind: "create" }
  | { readonly kind: "rename"; readonly disciplineId: string; readonly name: string }
  | { readonly kind: "trash"; readonly disciplineId: string; readonly name: string };

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return t("disciplines.meta.none");
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(parsed);
}

export function DisciplinesPage({ store }: DisciplinesPageProps) {
  const items = store((state) => state.items);
  const filter = store((state) => state.filter);
  const selectedId = store((state) => state.selectedId);
  const isLoading = store((state) => state.isLoading);
  const isSubmitting = store((state) => state.isSubmitting);
  const bannerError = store((state) => state.bannerError);
  const fieldError = store((state) => state.fieldError);

  const loadDisciplines = store((state) => state.loadDisciplines);
  const setFilter = store((state) => state.setFilter);
  const selectDiscipline = store((state) => state.selectDiscipline);
  const createDiscipline = store((state) => state.createDiscipline);
  const renameDiscipline = store((state) => state.renameDiscipline);
  const trashDiscipline = store((state) => state.trashDiscipline);
  const restoreDiscipline = store((state) => state.restoreDiscipline);
  const clearErrors = store((state) => state.clearErrors);
  const clearFieldError = store((state) => state.clearFieldError);
  const clearBannerError = store((state) => state.clearBannerError);

  const [modal, setModal] = useState<ModalState>({ kind: "closed" });

  useEffect(() => {
    void loadDisciplines();
  }, [loadDisciplines]);

  const selectedDiscipline =
    items.find((item) => item.id === selectedId) ?? null;

  const closeModal = useCallback(() => {
    clearFieldError();
    setModal({ kind: "closed" });
  }, [clearFieldError]);

  return (
    <section className="disciplines-page">
      <header className="page-header">
        <div className="page-header-copy">
          <p className="page-eyebrow">{t("disciplines.eyebrow")}</p>
          <h1 className="page-title">{t("disciplines.title")}</h1>
          <p className="page-subtitle">{t("disciplines.subtitle")}</p>
        </div>

        <button
          type="button"
          className="btn btn-focal"
          onClick={() => {
            clearErrors();
            setModal({ kind: "create" });
          }}
        >
          <PlusIcon size={16} />
          <span>{t("disciplines.cta.create")}</span>
        </button>
      </header>

      {bannerError ? (
        <div className="error-banner" role="alert">
          <div className="error-banner-body">
            <span className="error-banner-icon">
              <AlertIcon size={16} />
            </span>
            <span>{t(bannerError)}</span>
          </div>
          <button
            type="button"
            className="error-banner-dismiss"
            onClick={clearBannerError}
            aria-label={t("disciplines.error.dismiss")}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      ) : null}

      <div className="disciplines-toolbar">
        <div
          className="segmented-tabs"
          role="tablist"
          aria-label={t("disciplines.title")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={filter === "active"}
            className={
              filter === "active"
                ? "segmented-tab segmented-tab--active"
                : "segmented-tab"
            }
            onClick={() => {
              void setFilter("active");
            }}
          >
            {t("disciplines.tabs.active")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "trashed"}
            className={
              filter === "trashed"
                ? "segmented-tab segmented-tab--active"
                : "segmented-tab"
            }
            onClick={() => {
              void setFilter("trashed");
            }}
          >
            {t("disciplines.tabs.trashed")}
          </button>
        </div>
      </div>

      <div className="master-detail">
        <div className="master-pane">
          <div className="pane-header">
            <span>
              {filter === "active"
                ? t("disciplines.list.headerActive")
                : t("disciplines.list.headerTrashed")}
            </span>
            <span className="count-mono">{items.length}</span>
          </div>

          {isLoading ? (
            <div className="empty-state">
              <p className="empty-state-description">
                {t("disciplines.loading")}
              </p>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <h2 className="empty-state-title">
                {filter === "active"
                  ? t("disciplines.empty.activeTitle")
                  : t("disciplines.empty.trashedTitle")}
              </h2>
              <p className="empty-state-description">
                {filter === "active"
                  ? t("disciplines.empty.activeDescription")
                  : t("disciplines.empty.trashedDescription")}
              </p>
            </div>
          ) : (
            <ul className="discipline-list">
              {items.map((item) => {
                const isSelected = selectedDiscipline?.id === item.id;
                return (
                  <li key={item.id} className="discipline-row">
                    <button
                      type="button"
                      className={
                        isSelected
                          ? "discipline-row-button discipline-row-button--selected"
                          : "discipline-row-button"
                      }
                      aria-pressed={isSelected}
                      onClick={() => selectDiscipline(item.id)}
                    >
                      <span className="discipline-row-main">
                        <span className="discipline-row-name">{item.name}</span>
                        <span className="discipline-row-meta">
                          {item.status === "trashed"
                            ? `${t("disciplines.meta.trashedAt")}: ${formatTimestamp(item.trashedAt)}`
                            : item.id.slice(0, 8)}
                        </span>
                      </span>
                      <span
                        className={
                          item.status === "active"
                            ? "status-tag status-tag--active"
                            : "status-tag status-tag--trashed"
                        }
                      >
                        {item.status === "active"
                          ? t("disciplines.status.active")
                          : t("disciplines.status.trashed")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="detail-pane">
          {selectedDiscipline ? (
            <div className="detail-body">
              <div>
                <span
                  className={
                    selectedDiscipline.status === "active"
                      ? "status-tag status-tag--active"
                      : "status-tag status-tag--trashed"
                  }
                >
                  {selectedDiscipline.status === "active"
                    ? t("disciplines.status.active")
                    : t("disciplines.status.trashed")}
                </span>
              </div>

              <h2 className="detail-title">{selectedDiscipline.name}</h2>

              <div className="detail-meta-grid">
                <div className="meta-item">
                  <span className="meta-label">
                    {t("disciplines.meta.status")}
                  </span>
                  <span className="meta-value">
                    {selectedDiscipline.status === "active"
                      ? t("disciplines.status.active")
                      : t("disciplines.status.trashed")}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">{t("disciplines.meta.id")}</span>
                  <span className="meta-value">
                    {selectedDiscipline.id.slice(0, 8)}
                  </span>
                </div>
                {selectedDiscipline.status === "trashed" ? (
                  <div className="meta-item">
                    <span className="meta-label">
                      {t("disciplines.meta.trashedAt")}
                    </span>
                    <span className="meta-value">
                      {formatTimestamp(selectedDiscipline.trashedAt)}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="detail-actions">
                {selectedDiscipline.status === "active" ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={isSubmitting}
                      onClick={() => {
                        clearErrors();
                        setModal({
                          kind: "rename",
                          disciplineId: selectedDiscipline.id,
                          name: selectedDiscipline.name,
                        });
                      }}
                    >
                      <EditIcon size={15} />
                      <span>{t("disciplines.actions.rename")}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      disabled={isSubmitting}
                      onClick={() => {
                        clearErrors();
                        setModal({
                          kind: "trash",
                          disciplineId: selectedDiscipline.id,
                          name: selectedDiscipline.name,
                        });
                      }}
                    >
                      <TrashIcon size={15} />
                      <span>{t("disciplines.actions.trash")}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={isSubmitting}
                    onClick={() => {
                      void restoreDiscipline(selectedDiscipline.id);
                    }}
                  >
                    <RestoreIcon size={15} />
                    <span>{t("disciplines.actions.restore")}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <h2 className="empty-state-title">
                {t("disciplines.inspector.emptyTitle")}
              </h2>
              <p className="empty-state-description">
                {t("disciplines.inspector.emptyDescription")}
              </p>
            </div>
          )}
        </aside>
      </div>

      {modal.kind === "create" ? (
        <DisciplineFormModal
          mode="create"
          isSubmitting={isSubmitting}
          fieldError={fieldError}
          bannerError={bannerError}
          onSubmit={createDiscipline}
          onClose={closeModal}
          onClearError={clearFieldError}
        />
      ) : null}

      {modal.kind === "rename" ? (
        <DisciplineFormModal
          mode="rename"
          initialName={modal.name}
          isSubmitting={isSubmitting}
          fieldError={fieldError}
          bannerError={bannerError}
          onSubmit={(rawName) => renameDiscipline(modal.disciplineId, rawName)}
          onClose={closeModal}
          onClearError={clearFieldError}
        />
      ) : null}

      {modal.kind === "trash" ? (
        <TrashDisciplineModal
          disciplineName={modal.name}
          isSubmitting={isSubmitting}
          bannerError={bannerError}
          onConfirm={() => trashDiscipline(modal.disciplineId)}
          onClose={closeModal}
        />
      ) : null}
    </section>
  );
}
