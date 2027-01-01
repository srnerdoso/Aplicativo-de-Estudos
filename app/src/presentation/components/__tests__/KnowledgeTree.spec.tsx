import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DisciplineDto, SubjectDto } from "../../../application/knowledge";
import { Clock } from "../../../application/shared";
import { KnowledgeTree } from "../KnowledgeTree";
import { SubjectInspector } from "../SubjectInspector";

const fixedClock: Clock = {
  nowIso: () => "2026-12-31T12:00:00Z",
};

const activeDisciplines: readonly DisciplineDto[] = [
  {
    id: "d-a",
    name: "Álgebra",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
  {
    id: "d-b",
    name: "Biologia",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
];

const activeSubjects: readonly SubjectDto[] = [
  {
    id: "s-2",
    disciplineId: "d-a",
    name: "Matrizes",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
  {
    id: "s-1",
    disciplineId: "d-a",
    name: "Vetores",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
];

describe("KnowledgeTree & SubjectInspector", () => {
  it("starts collapsed on active tab, shows count only on discipline, omits expand button for 0 children", async () => {
    const user = userEvent.setup();
    const onToggleExpanded = vi.fn();

    const { rerender } = render(
      <KnowledgeTree
        filter="active"
        disciplines={activeDisciplines}
        subjects={activeSubjects}
        disciplineNamesById={{ "d-a": "Álgebra", "d-b": "Biologia" }}
        selectedNode={{ kind: "discipline", id: "d-a" }}
        expandedIds={[]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={onToggleExpanded}
      />,
    );

    expect(screen.getByTestId("discipline-subject-count-d-a")).toHaveTextContent("2");
    expect(screen.getByTestId("discipline-subject-count-d-b")).toHaveTextContent("0");
    expect(screen.queryByText("Matrizes")).toBeNull();
    expect(screen.queryByRole("button", { name: /Expandir Biologia/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Expandir Álgebra/i }));
    expect(onToggleExpanded).toHaveBeenCalledWith("d-a");

    rerender(
      <KnowledgeTree
        filter="active"
        disciplines={activeDisciplines}
        subjects={activeSubjects}
        disciplineNamesById={{ "d-a": "Álgebra", "d-b": "Biologia" }}
        selectedNode={{ kind: "discipline", id: "d-a" }}
        expandedIds={["d-a"]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={onToggleExpanded}
      />,
    );

    expect(screen.getByText("Matrizes")).toBeInTheDocument();
    expect(screen.getByText("Vetores")).toBeInTheDocument();
  });

  it("groups trashed items strictly by disciplineId + trashBatchId and renders standalone roots", () => {
    const trashedDisciplines: readonly DisciplineDto[] = [
      {
        id: "d1",
        name: "Disciplina 1",
        status: "trashed",
        trashedAt: "2026-12-29T10:00:00Z",
        trashBatchId: "B1",
      },
    ];
    const trashedSubjects: readonly SubjectDto[] = [
      {
        id: "s-d2",
        disciplineId: "d2",
        name: "Assunto Isolado",
        status: "trashed",
        trashedAt: "2026-12-30T10:00:00Z",
        trashBatchId: "B2",
      },
      {
        id: "s-b1-a",
        disciplineId: "d1",
        name: "Filho B1 A",
        status: "trashed",
        trashedAt: "2026-12-29T10:00:00Z",
        trashBatchId: "B1",
      },
      {
        id: "s-b1-b",
        disciplineId: "d1",
        name: "Filho B1 B",
        status: "trashed",
        trashedAt: "2026-12-29T10:00:00Z",
        trashBatchId: "B1",
      },
      {
        id: "s-b0",
        disciplineId: "d1",
        name: "Filho Lote Anterior",
        status: "trashed",
        trashedAt: "2026-12-28T10:00:00Z",
        trashBatchId: "B0",
      },
    ];

    render(
      <KnowledgeTree
        filter="trashed"
        disciplines={trashedDisciplines}
        subjects={trashedSubjects}
        disciplineNamesById={{ d1: "Disciplina 1", d2: "Disciplina 2" }}
        selectedNode={null}
        expandedIds={["d1"]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={vi.fn()}
      />,
    );

    expect(screen.getByText("2 assuntos")).toBeInTheDocument();
    expect(screen.getByText("Assunto Isolado")).toBeInTheDocument();
    expect(screen.getByText("Disciplina 2")).toBeInTheDocument();
    expect(screen.getByText("Filho Lote Anterior")).toBeInTheDocument();
    expect(screen.getByText("Filho B1 A")).toBeInTheDocument();
    expect(screen.getByText("Filho B1 B")).toBeInTheDocument();
  });

  it("renders SubjectInspector with parent warning when parent discipline is trashed", () => {
    render(
      <SubjectInspector
        subject={{
          id: "12345678-aaaa-4bbb-8ccc-1234567890ab",
          disciplineId: "d1",
          name: "Termodinâmica",
          status: "trashed",
          trashedAt: "2026-12-30T10:00:00Z",
          trashBatchId: "B1",
        }}
        parentDisciplineName="Física"
        isParentTrashed={true}
        clock={fixedClock}
      />,
    );

    expect(screen.getByText("Termodinâmica")).toBeInTheDocument();
    expect(screen.getByText("Física")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      /disciplina pai também está na lixeira/i,
    );
  });
});
