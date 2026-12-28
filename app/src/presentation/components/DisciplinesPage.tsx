import { useCallback, useEffect, useState } from "react";
import type { Clock } from "../../application/shared";
import { t } from "../i18n/t";
import { cn } from "../lib/cn";
import {
  resolveDisciplinesListViewState,
  shouldShowLoadErrorBanner,
} from "../lib/disciplines-view-state";
import {
  calculateTrashRetention,
  SYSTEM_CLOCK,
  type TrashRetentionResult,
} from "../lib/trash-retention";
import {
  DISCIPLINE_CREATE_DRAFT_KEY,
  DisciplinesStore,
  getDisciplineRenameDraftKey,
} from "../stores/disciplines-store";
import { DisciplineFormModal } from "./DisciplineFormModal";
import {
  CloseIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from "./Icons";
import { TrashDisciplineModal } from "./TrashDisciplineModal";
import { Button } from "./ui/Button";
import { ErrorBanner } from "./ui/ErrorBanner";
import { StatusTag } from "./ui/StatusTag";

interface DisciplinesPageProps {
  readonly store: DisciplinesStore;
  readonly clock?: Clock;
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

function formatTrashRetentionLabel(retention: TrashRetentionResult): string {
  if (retention.status === "expired") {
    return t("disciplines.retention.expired");
  }
  if (retention.daysRemaining === 1) {
    return t("disciplines.retention.oneDayRemaining");
  }
  return t("disciplines.retention.daysRemaining", {
    count: retention.daysRemaining,
  });
}

export function DisciplinesPage({
  store,
  clock = SYSTEM_CLOCK,
}: DisciplinesPageProps) {
  const items = store((state) => state.items);
  const filter = store((state) => state.filter);
  const selectedId = store((state) => state.selectedId);
  const isLoading = store((state) => state.isLoading);
  const isSubmitting = store((state) => state.isSubmitting);
  const loadError = store((state) => state.loadError);
  const bannerError = store((state) => state.bannerError);
  const fieldError = store((state) => state.fieldError);
  const restoreFeedback = store((state) => state.restoreFeedback);

  const loadDisciplines = store((state) => state.loadDisciplines);
  const setFilter = store((state) => state.setFilter);
  const selectDiscipline = store((state) => state.selectDiscipline);
  const createDiscipline = store((state) => state.createDiscipline);
  const renameDiscipline = store((state) => state.renameDiscipline);
  const trashDiscipline = store((state) => state.trashDiscipline);
  const restoreDiscipline = store((state) => state.restoreDiscipline);
  const dismissRestoreFeedback = store(
    (state) => state.dismissRestoreFeedback,
  );
  const viewRestoredInActive = store((state) => state.viewRestoredInActive);
  const clearErrors = store((state) => state.clearErrors);
  const clearLoadError = store((state) => state.clearLoadError);
  const clearFieldError = store((state) => state.clearFieldError);
  const clearBannerError = store((state) => state.clearBannerError);

  const [modal, setModal] = useState<ModalState>({ kind: "closed" });

  useEffect(() => {
    void loadDisciplines();
  }, [loadDisciplines]);

  const selectedDiscipline =
    items.find((item) => item.id === selectedId) ?? null;

  const listViewState = resolveDisciplinesListViewState({
    isLoading,
    itemCount: items.length,
    loadError,
  });

  const showLoadErrorBanner = shouldShowLoadErrorBanner({
    isLoading,
    itemCount: items.length,
    loadError,
  });

  const closeModal = useCallback(() => {
    clearFieldError();
    setModal({ kind: "closed" });
  }, [clearFieldError]);

  return (
    <section className="flex flex-col flex-1 max-w-[1120px] w-full mx-auto px-4 pt-[18px] pb-6 gap-[18px] md:px-5 md:pt-6 md:pb-8 md:gap-6 lg:px-9 lg:pt-8 lg:pb-10">
      <header className="flex flex-col items-stretch gap-4 pb-5 border-b border-border-hairline md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[11px] tracking-[0.08em] uppercase text-text-muted m-0 mb-[6px]">
            {t("disciplines.eyebrow")}
          </p>
          <h1 className="font-serif text-[26px] md:text-[32px] font-medium leading-[1.15] tracking-[-0.02em] m-0 mb-[6px] text-text-primary">
            {t("disciplines.title")}
          </h1>
          <p className="m-0 text-[14px] text-text-secondary">
            {t("disciplines.subtitle")}
          </p>
        </div>

        <Button
          variant="focal"
          onClick={() => {
            clearErrors();
            setModal({ kind: "create" });
          }}
        >
          <PlusIcon size={16} />
          <span>{t("disciplines.cta.create")}</span>
        </Button>
      </header>

      {bannerError ? (
        <ErrorBanner
          message={t(bannerError)}
          onDismiss={clearBannerError}
          dismissAriaLabel={t("disciplines.error.dismiss")}
        />
      ) : null}

      {showLoadErrorBanner && loadError ? (
        <ErrorBanner
          message={t(loadError)}
          onDismiss={clearLoadError}
          dismissAriaLabel={t("disciplines.error.dismiss")}
        />
      ) : null}

      {restoreFeedback ? (
        <div
          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-accent-structural-tint border border-border-hairline border-l-[length:var(--bar-width)] border-l-accent-structural rounded-sm text-[13px] text-text-primary"
          role="status"
          aria-live="polite"
        >
          <span className="min-w-0 break-words">
            {t("disciplines.restoreFeedback.message", {
              name: restoreFeedback.disciplineName,
            })}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              className="bg-transparent border-0 p-0 text-[13px] font-medium text-text-secondary hover:text-text-primary underline underline-offset-2 cursor-pointer disabled:opacity-50"
              disabled={isSubmitting}
              onClick={() => {
                void viewRestoredInActive();
              }}
            >
              {t("disciplines.restoreFeedback.viewInActive")}
            </button>
            <button
              type="button"
              className="bg-transparent border border-transparent rounded-sm p-1 text-text-secondary cursor-pointer inline-flex hover:border-border-hairline hover:text-text-primary"
              aria-label={t("disciplines.restoreFeedback.dismissAria")}
              onClick={dismissRestoreFeedback}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <div
          className="inline-flex border border-border-hairline rounded-sm bg-bg-surface p-[2px]"
          role="tablist"
          aria-label={t("disciplines.title")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={filter === "active"}
            className={cn(
              "inline-flex items-center gap-2 px-[14px] py-[6px] border border-transparent rounded-sm bg-transparent text-text-secondary text-[13px] font-medium cursor-pointer hover:text-text-primary",
              filter === "active" &&
                "bg-bg-elevated border-border-hairline text-text-primary",
            )}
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
            className={cn(
              "inline-flex items-center gap-2 px-[14px] py-[6px] border border-transparent rounded-sm bg-transparent text-text-secondary text-[13px] font-medium cursor-pointer hover:text-text-primary",
              filter === "trashed" &&
                "bg-bg-elevated border-border-hairline text-text-primary",
            )}
            onClick={() => {
              void setFilter("trashed");
            }}
          >
            {t("disciplines.tabs.trashed")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] border border-border-hairline rounded-sm bg-bg-elevated min-h-[380px]">
        <div className="flex flex-col min-w-0 border-b border-border-hairline lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border-hairline bg-bg-surface font-mono text-[11px] tracking-[0.06em] uppercase text-text-secondary">
            <span>
              {filter === "active"
                ? t("disciplines.list.headerActive")
                : t("disciplines.list.headerTrashed")}
            </span>
            <span className="font-mono text-[12px] tabular-nums text-text-muted">
              {items.length}
            </span>
          </div>

          {listViewState === "loading" ? (
            <div className="flex flex-col items-center justify-center text-center px-6 py-12 gap-2 flex-1 text-text-secondary">
              <p className="m-0 text-[13px] text-text-muted max-w-[320px]">
                {t("disciplines.loading")}
              </p>
            </div>
          ) : listViewState === "error" && loadError !== null ? (
            <div
              className="flex flex-col items-center justify-center text-center px-6 py-12 gap-3 flex-1 text-text-secondary"
              role="alert"
            >
              <h2 className="font-serif text-[18px] font-medium text-text-primary m-0">
                {t("disciplines.loadError.title")}
              </h2>
              <p className="m-0 text-[13px] text-text-muted max-w-[320px]">
                {t(loadError)}
              </p>
              <Button
                variant="ghost"
                onClick={() => {
                  void loadDisciplines();
                }}
              >
                {t("disciplines.loadError.retry")}
              </Button>
            </div>
          ) : listViewState === "empty" ? (
            <div className="flex flex-col items-center justify-center text-center px-6 py-12 gap-2 flex-1 text-text-secondary">
              <h2 className="font-serif text-[18px] font-medium text-text-primary m-0">
                {filter === "active"
                  ? t("disciplines.empty.activeTitle")
                  : t("disciplines.empty.trashedTitle")}
              </h2>
              <p className="m-0 text-[13px] text-text-muted max-w-[320px]">
                {filter === "active"
                  ? t("disciplines.empty.activeDescription")
                  : t("disciplines.empty.trashedDescription")}
              </p>
            </div>
          ) : (
            <ul className="list-none m-0 p-0 flex flex-col">
              {items.map((item) => {
                const isSelected = selectedDiscipline?.id === item.id;
                const itemRetention =
                  item.status === "trashed"
                    ? calculateTrashRetention(item.trashedAt, clock)
                    : null;
                return (
                  <li
                    key={item.id}
                    className="border-b border-border-hairline"
                  >
                    <button
                      type="button"
                      className={cn(
                        "flex items-center justify-between gap-3 w-full px-4 py-[14px] border-0 border-l-[length:var(--bar-width)] border-l-transparent bg-transparent text-left cursor-pointer hover:bg-bg-primary",
                        isSelected &&
                          "bg-accent-structural-tint border-l-accent-structural",
                      )}
                      aria-pressed={isSelected}
                      onClick={() => selectDiscipline(item.id)}
                    >
                      <span className="min-w-0 flex flex-col gap-[2px]">
                        <span className="text-[15px] font-medium text-text-primary overflow-hidden text-ellipsis whitespace-nowrap">
                          {item.name}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-text-muted">
                          {item.status === "trashed" ? (
                            <>
                              {`${t("disciplines.meta.trashedAt")}: ${formatTimestamp(item.trashedAt)}`}
                              {itemRetention ? (
                                <>
                                  {" · "}
                                  <span
                                    className={cn(
                                      itemRetention.status === "expired" &&
                                        "text-danger",
                                    )}
                                  >
                                    {formatTrashRetentionLabel(itemRetention)}
                                  </span>
                                </>
                              ) : null}
                            </>
                          ) : (
                            item.id.slice(0, 8)
                          )}
                        </span>
                      </span>
                      <StatusTag variant={item.status}>
                        {item.status === "active"
                          ? t("disciplines.status.active")
                          : t("disciplines.status.trashed")}
                      </StatusTag>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="flex flex-col min-w-0 border-l-[length:var(--bar-width)] border-l-accent-structural bg-bg-elevated">
          {selectedDiscipline ? (
            <div className="px-[22px] py-6 flex flex-col gap-5 flex-1">
              <div>
                <StatusTag variant={selectedDiscipline.status}>
                  {selectedDiscipline.status === "active"
                    ? t("disciplines.status.active")
                    : t("disciplines.status.trashed")}
                </StatusTag>
              </div>

              <h2 className="font-serif text-[24px] font-medium leading-[1.25] m-0 text-text-primary break-words">
                {selectedDiscipline.name}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 py-[14px] border-t border-b border-border-hairline">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-text-muted">
                    {t("disciplines.meta.status")}
                  </span>
                  <span className="font-mono text-[12px] tabular-nums text-text-primary overflow-hidden text-ellipsis whitespace-nowrap">
                    {selectedDiscipline.status === "active"
                      ? t("disciplines.status.active")
                      : t("disciplines.status.trashed")}
                  </span>
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-text-muted">
                    {t("disciplines.meta.id")}
                  </span>
                  <span className="font-mono text-[12px] tabular-nums text-text-primary overflow-hidden text-ellipsis whitespace-nowrap">
                    {selectedDiscipline.id.slice(0, 8)}
                  </span>
                </div>
                {selectedDiscipline.status === "trashed" ? (
                  <>
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-text-muted">
                        {t("disciplines.meta.trashedAt")}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-text-primary overflow-hidden text-ellipsis whitespace-nowrap">
                        {formatTimestamp(selectedDiscipline.trashedAt)}
                      </span>
                    </div>
                    {(() => {
                      const selectedRetention = calculateTrashRetention(
                        selectedDiscipline.trashedAt,
                        clock,
                      );
                      return (
                        <div className="flex flex-col gap-1 min-w-0">
                          <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-text-muted">
                            {t("disciplines.meta.retention")}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-[12px] tabular-nums overflow-hidden text-ellipsis whitespace-nowrap",
                              selectedRetention?.status === "expired"
                                ? "text-danger"
                                : "text-text-primary",
                            )}
                          >
                            {selectedRetention
                              ? formatTrashRetentionLabel(selectedRetention)
                              : t("disciplines.meta.none")}
                          </span>
                        </div>
                      );
                    })()}
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-[10px] mt-auto">
                {selectedDiscipline.status === "active" ? (
                  <>
                    <Button
                      variant="ghost"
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
                    </Button>
                    <Button
                      variant="danger-outline"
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
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => {
                      void restoreDiscipline(selectedDiscipline.id);
                    }}
                  >
                    <RestoreIcon size={15} />
                    <span>{t("disciplines.actions.restore")}</span>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center text-center px-6 py-12 gap-2 flex-1 text-text-secondary">
              <h2 className="font-serif text-[18px] font-medium text-text-primary m-0">
                {t("disciplines.inspector.emptyTitle")}
              </h2>
              <p className="m-0 text-[13px] text-text-muted max-w-[320px]">
                {t("disciplines.inspector.emptyDescription")}
              </p>
            </div>
          )}
        </aside>
      </div>

      {modal.kind === "create" ? (
        <DisciplineFormModal
          mode="create"
          draftKey={DISCIPLINE_CREATE_DRAFT_KEY}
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
          draftKey={getDisciplineRenameDraftKey(modal.disciplineId)}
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
