import React from "react";
import { DisciplineDto, SubjectDto } from "../../application/knowledge";
import { Clock } from "../../application/shared";
import { LifecycleStatus } from "../../domain/knowledge";
import { t } from "../i18n/t";
import { cn } from "../lib/cn";
import {
  KnowledgeNodeSelection,
  buildTrashTreeRoots,
  countSubjectsByDiscipline,
  groupSubjectsByDiscipline,
} from "../lib/knowledge-tree";
import {
  TrashRetentionResult,
  calculateTrashRetention,
} from "../lib/trash-retention";

export interface KnowledgeTreeProps {
  readonly filter: LifecycleStatus;
  readonly disciplines: readonly DisciplineDto[];
  readonly subjects: readonly SubjectDto[];
  readonly disciplineNamesById: Readonly<Record<string, string>>;
  readonly selectedNode: KnowledgeNodeSelection | null;
  readonly expandedIds: readonly string[];
  readonly clock: Clock;
  readonly onSelectNode: (node: KnowledgeNodeSelection) => void;
  readonly onToggleExpanded: (id: string) => void;
}

function formatSubjectCountLabel(count: number): string {
  if (count === 1) {
    return t("subjects.tree.subjectSingular");
  }
  return t("subjects.tree.subjectPlural", { count });
}

function formatRetentionLabel(
  retention: TrashRetentionResult | null,
): string | null {
  if (!retention) {
    return null;
  }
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

export const KnowledgeTree: React.FC<KnowledgeTreeProps> = ({
  filter,
  disciplines,
  subjects,
  disciplineNamesById,
  selectedNode,
  expandedIds,
  clock,
  onSelectNode,
  onToggleExpanded,
}) => {
  if (filter === "active") {
    const counts = countSubjectsByDiscipline(subjects);
    const grouped = groupSubjectsByDiscipline(subjects);

    return (
      <div className="divide-y divide-border-hairline" role="tree">
        {disciplines.map((discipline) => {
          const children = grouped[discipline.id] ?? [];
          const count = counts[discipline.id] ?? 0;
          const isExpanded = expandedIds.includes(discipline.id);
          const isSelected =
            selectedNode?.kind === "discipline" &&
            selectedNode.id === discipline.id;

          return (
            <div
              key={discipline.id}
              role="treeitem"
              aria-selected={isSelected}
              aria-expanded={count > 0 ? isExpanded : undefined}
            >
              <div
                className={cn(
                  "flex w-full items-center gap-2 border-l-[length:var(--bar-width)] border-l-transparent px-4 py-3 text-left transition-colors",
                  isSelected
                    ? "bg-accent-structural-tint border-l-accent-structural text-text-primary"
                    : "text-text-primary hover:bg-bg-primary",
                )}
              >
                {count > 0 ? (
                  <button
                    type="button"
                    aria-label={`${isExpanded ? t("subjects.tree.collapse") : t("subjects.tree.expand")} ${discipline.name}`}
                    onClick={() => onToggleExpanded(discipline.id)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs text-text-muted hover:bg-bg-elevated hover:text-text-primary"
                  >
                    {isExpanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="h-6 w-6 shrink-0" aria-hidden="true" />
                )}

                <button
                  type="button"
                  onClick={() =>
                    onSelectNode({ kind: "discipline", id: discipline.id })
                  }
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <span className="truncate text-sm font-medium">
                    {discipline.name}
                  </span>
                  <span
                    className="shrink-0 text-xs tabular-nums text-text-muted"
                    data-testid={`discipline-subject-count-${discipline.id}`}
                  >
                    {count}
                  </span>
                </button>
              </div>

              {count > 0 && isExpanded ? (
                <div className="border-t border-border-hairline bg-bg-elevated">
                  {children.map((subject) => {
                    const isSubjectSelected =
                      selectedNode?.kind === "subject" &&
                      selectedNode.id === subject.id;

                    return (
                      <button
                        key={subject.id}
                        type="button"
                        onClick={() =>
                          onSelectNode({ kind: "subject", id: subject.id })
                        }
                        className={cn(
                          "flex w-full items-center border-l-[length:var(--bar-width)] border-l-transparent py-2.5 pl-12 pr-4 text-left text-sm transition-colors",
                          isSubjectSelected
                            ? "bg-accent-structural-tint border-l-accent-structural font-medium text-text-primary"
                            : "text-text-secondary hover:bg-bg-primary hover:text-text-primary",
                        )}
                      >
                        <span className="truncate">{subject.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  const trashRoots = buildTrashTreeRoots(
    disciplines,
    subjects,
    disciplineNamesById,
  );

  return (
    <div className="divide-y divide-border-hairline" role="tree">
      {trashRoots.map((root) => {
        if (root.kind === "discipline") {
          const { discipline, children } = root;
          const isExpanded = expandedIds.includes(discipline.id);
          const isSelected =
            selectedNode?.kind === "discipline" &&
            selectedNode.id === discipline.id;

          return (
            <div
              key={`d:${discipline.id}`}
              role="treeitem"
              aria-selected={isSelected}
              aria-expanded={children.length > 0 ? isExpanded : undefined}
            >
              <div
                className={cn(
                  "flex w-full items-center gap-2 border-l-[length:var(--bar-width)] border-l-transparent px-4 py-3 text-left transition-colors",
                  isSelected
                    ? "bg-accent-structural-tint border-l-accent-structural text-text-primary"
                    : "text-text-primary hover:bg-bg-primary",
                )}
              >
                {children.length > 0 ? (
                  <button
                    type="button"
                    aria-label={`${isExpanded ? t("subjects.tree.collapse") : t("subjects.tree.expand")} ${discipline.name}`}
                    onClick={() => onToggleExpanded(discipline.id)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs text-text-muted hover:bg-bg-elevated hover:text-text-primary"
                  >
                    {isExpanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="h-6 w-6 shrink-0" aria-hidden="true" />
                )}

                <button
                  type="button"
                  onClick={() =>
                    onSelectNode({ kind: "discipline", id: discipline.id })
                  }
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {discipline.name}
                    </div>
                    {children.length > 0 ? (
                      <div className="text-xs text-text-muted">
                        {formatSubjectCountLabel(children.length)}
                      </div>
                    ) : null}
                  </div>
                  {discipline.trashedAt ? (
                    <span className="shrink-0 text-xs text-text-muted">
                      {formatRetentionLabel(
                        calculateTrashRetention(discipline.trashedAt, clock),
                      )}
                    </span>
                  ) : null}
                </button>
              </div>

              {children.length > 0 && isExpanded ? (
                <div className="border-t border-border-hairline bg-bg-elevated">
                  {children.map((subject) => {
                    const isSubjectSelected =
                      selectedNode?.kind === "subject" &&
                      selectedNode.id === subject.id;

                    return (
                      <button
                        key={`s:${subject.id}`}
                        type="button"
                        onClick={() =>
                          onSelectNode({ kind: "subject", id: subject.id })
                        }
                        className={cn(
                          "flex w-full items-center border-l-[length:var(--bar-width)] border-l-transparent py-2.5 pl-12 pr-4 text-left text-sm transition-colors",
                          isSubjectSelected
                            ? "bg-accent-structural-tint border-l-accent-structural font-medium text-text-primary"
                            : "text-text-secondary hover:bg-bg-primary hover:text-text-primary",
                        )}
                      >
                        <span className="truncate">{subject.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        }

        const { subject, parentDisciplineName } = root;
        const isSelected =
          selectedNode?.kind === "subject" && selectedNode.id === subject.id;

        return (
          <div
            key={`s:${subject.id}`}
            role="treeitem"
            aria-selected={isSelected}
          >
            <div
              className={cn(
                "flex w-full items-center gap-2 border-l-[length:var(--bar-width)] border-l-transparent px-4 py-3 text-left transition-colors",
                isSelected
                  ? "bg-accent-structural-tint border-l-accent-structural text-text-primary"
                  : "text-text-primary hover:bg-bg-primary",
              )}
            >
              <span className="h-6 w-6 shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() =>
                  onSelectNode({ kind: "subject", id: subject.id })
                }
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {subject.name}
                  </div>
                  <div className="truncate text-xs text-text-muted">
                    {parentDisciplineName ??
                      t("subjects.inspector.unknownDiscipline")}
                  </div>
                </div>
                {subject.trashedAt ? (
                  <span className="shrink-0 text-xs text-text-muted">
                    {formatRetentionLabel(
                      calculateTrashRetention(subject.trashedAt, clock),
                    )}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
