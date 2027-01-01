import React from "react";
import { SubjectDto } from "../../application/knowledge";
import { Clock } from "../../application/shared";
import { t } from "../i18n/t";
import {
  TrashRetentionResult,
  calculateTrashRetention,
} from "../lib/trash-retention";
import { StatusTag } from "./ui/StatusTag";

export interface SubjectInspectorProps {
  readonly subject: SubjectDto;
  readonly parentDisciplineName: string | null;
  readonly isParentTrashed: boolean;
  readonly clock: Clock;
}

const ptBrDateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

function formatTrashedTimestamp(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return iso;
  }
  return ptBrDateTime.format(new Date(ms));
}

function formatRetentionLabel(retention: TrashRetentionResult): string {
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

export const SubjectInspector: React.FC<SubjectInspectorProps> = ({
  subject,
  parentDisciplineName,
  isParentTrashed,
  clock,
}) => {
  const isTrashed = subject.status === "trashed";
  const retention =
    isTrashed && subject.trashedAt
      ? calculateTrashRetention(subject.trashedAt, clock)
      : null;

  return (
    <div className="px-[22px] py-6 flex flex-col gap-5 flex-1">
      <div>
        <StatusTag variant={subject.status}>
          {subject.status === "active"
            ? t("subjects.status.active")
            : t("disciplines.status.trashed")}
        </StatusTag>
      </div>

      <div>
        <div className="text-xs font-medium uppercase tracking-wider text-text-muted">
          {t("subjects.inspector.title")}
        </div>
        <h2 className="mt-1 text-xl font-semibold text-text-primary">
          {subject.name}
        </h2>
        <div className="mt-1 text-xs font-mono text-text-muted">
          {subject.id.slice(0, 8)}
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-text-muted">
            {t("subjects.inspector.parentDiscipline")}
          </dt>
          <dd className="mt-1 text-sm font-medium text-text-primary">
            {parentDisciplineName ?? t("subjects.inspector.unknownDiscipline")}
          </dd>
        </div>

        {retention ? (
          <div>
            <dt className="text-xs font-medium text-text-muted">
              {t("subjects.meta.trashedAt")}
            </dt>
            <dd className="mt-1 text-sm text-text-primary">
              {formatTrashedTimestamp(subject.trashedAt)} (
              {formatRetentionLabel(retention)})
            </dd>
          </div>
        ) : null}
      </dl>

      {isTrashed && isParentTrashed ? (
        <div
          role="note"
          className="rounded-md border border-border-hairline bg-bg-primary px-4 py-3 text-sm text-text-secondary"
        >
          {t("subjects.inspector.parentTrashedWarning")}
        </div>
      ) : null}
    </div>
  );
};
