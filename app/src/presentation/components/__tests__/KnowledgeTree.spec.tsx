import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DisciplineDto, SubjectDto } from "../../../application/knowledge";
import { Clock } from "../../../application/shared";
import { createDisciplinesStore } from "../../stores/disciplines-store";
import { DisciplinesPage } from "../DisciplinesPage";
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

const mixedSubjectsForActiveTab: readonly SubjectDto[] = [
  {
    id: "s-z",
    disciplineId: "d-a",
    name: "Zootecnia",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
  {
    id: "s-t",
    disciplineId: "d-a",
    name: "Apagado",
    status: "trashed",
    trashedAt: "2026-12-30T10:00:00Z",
    trashBatchId: "b-t",
  },
  {
    id: "s-e",
    disciplineId: "d-a",
    name: "Ética",
    status: "active",
    trashedAt: null,
    trashBatchId: null,
  },
];

describe("KnowledgeTree & SubjectInspector", () => {
  it("starts collapsed on active tab, filters out trashed subjects, sorts pt-BR, and omits expand button for 0 children", async () => {
    const user = userEvent.setup();
    const onToggleExpanded = vi.fn();

    const { rerender } = render(
      <KnowledgeTree
        filter="active"
        disciplines={activeDisciplines}
        subjects={mixedSubjectsForActiveTab}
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
    expect(screen.queryByText("Ética")).toBeNull();
    expect(screen.queryByText("Apagado")).toBeNull();
    expect(screen.queryByRole("button", { name: /Expandir Biologia/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Expandir Álgebra/i }));
    expect(onToggleExpanded).toHaveBeenCalledWith("d-a");

    rerender(
      <KnowledgeTree
        filter="active"
        disciplines={activeDisciplines}
        subjects={mixedSubjectsForActiveTab}
        disciplineNamesById={{ "d-a": "Álgebra", "d-b": "Biologia" }}
        selectedNode={{ kind: "discipline", id: "d-a" }}
        expandedIds={["d-a"]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={onToggleExpanded}
      />,
    );

    expect(screen.queryByText("Apagado")).toBeNull();
    const eNode = screen.getByText("Ética");
    const zNode = screen.getByText("Zootecnia");
    expect(
      eNode.compareDocumentPosition(zNode) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders trashed roots collapsed in exact order [S_D2, D1, S_D1_B0], omits empty batch expand, and reveals only B1 children on expand", () => {
    const trashedDisciplines: readonly DisciplineDto[] = [
      {
        id: "d1",
        name: "Disciplina 1",
        status: "trashed",
        trashedAt: "2026-12-29T10:00:00Z",
        trashBatchId: "B1",
      },
      {
        id: "d3-empty",
        name: "Disciplina Vazia",
        status: "trashed",
        trashedAt: "2026-12-27T10:00:00Z",
        trashBatchId: "B3",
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
        id: "s-b1-z",
        disciplineId: "d1",
        name: "Filho B1 Z",
        status: "trashed",
        trashedAt: "2026-12-29T10:00:00Z",
        trashBatchId: "B1",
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
        id: "s-b0",
        disciplineId: "d1",
        name: "Filho Lote Anterior",
        status: "trashed",
        trashedAt: "2026-12-28T10:00:00Z",
        trashBatchId: "B0",
      },
    ];

    const { rerender } = render(
      <KnowledgeTree
        filter="trashed"
        disciplines={trashedDisciplines}
        subjects={trashedSubjects}
        disciplineNamesById={{
          d1: "Disciplina 1",
          d2: "Disciplina 2",
          "d3-empty": "Disciplina Vazia",
        }}
        selectedNode={null}
        expandedIds={[]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={vi.fn()}
      />,
    );

    const treeItems = screen.getAllByRole("treeitem");
    expect(treeItems).toHaveLength(4);
    expect(within(treeItems[0]).getByText("Assunto Isolado")).toBeInTheDocument();
    expect(within(treeItems[0]).getByText("Disciplina 2")).toBeInTheDocument();
    expect(within(treeItems[1]).getByText("Disciplina 1")).toBeInTheDocument();
    expect(within(treeItems[1]).getByText("2 assuntos")).toBeInTheDocument();
    expect(within(treeItems[2]).getByText("Filho Lote Anterior")).toBeInTheDocument();
    expect(within(treeItems[2]).getByText("Disciplina 1")).toBeInTheDocument();
    expect(within(treeItems[3]).getByText("Disciplina Vazia")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: /Expandir Disciplina Vazia/i }),
    ).toBeNull();
    expect(screen.queryByText("Filho B1 A")).toBeNull();

    rerender(
      <KnowledgeTree
        filter="trashed"
        disciplines={trashedDisciplines}
        subjects={trashedSubjects}
        disciplineNamesById={{
          d1: "Disciplina 1",
          d2: "Disciplina 2",
          "d3-empty": "Disciplina Vazia",
        }}
        selectedNode={null}
        expandedIds={["d1"]}
        clock={fixedClock}
        onSelectNode={vi.fn()}
        onToggleExpanded={vi.fn()}
      />,
    );

    const childA = screen.getByText("Filho B1 A");
    const childZ = screen.getByText("Filho B1 Z");
    expect(
      childA.compareDocumentPosition(childZ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders SubjectInspector for active, trashed with active parent, and trashed with trashed parent + retention boundaries", () => {
    const { rerender } = render(
      <SubjectInspector
        subject={{
          id: "12345678-aaaa-4bbb-8ccc-1234567890ab",
          disciplineId: "d1",
          name: "Termodinâmica",
          status: "active",
          trashedAt: null,
          trashBatchId: null,
        }}
        parentDisciplineName="Física"
        isParentTrashed={false}
        clock={fixedClock}
      />,
    );

    expect(screen.getByText("Ativo")).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();

    rerender(
      <SubjectInspector
        subject={{
          id: "12345678-aaaa-4bbb-8ccc-1234567890ab",
          disciplineId: "d1",
          name: "Termodinâmica",
          status: "trashed",
          trashedAt: "2026-12-29T12:00:00Z",
          trashBatchId: "B1",
        }}
        parentDisciplineName="Física"
        isParentTrashed={false}
        clock={fixedClock}
      />,
    );

    expect(screen.getByText(/28 dias/)).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();

    rerender(
      <SubjectInspector
        subject={{
          id: "12345678-aaaa-4bbb-8ccc-1234567890ab",
          disciplineId: "d1",
          name: "Termodinâmica",
          status: "trashed",
          trashedAt: "2026-12-02T12:00:00Z",
          trashBatchId: "B1",
        }}
        parentDisciplineName="Física"
        isParentTrashed={false}
        clock={fixedClock}
      />,
    );

    expect(screen.getByText(/1 dia restante/)).toBeInTheDocument();

    rerender(
      <SubjectInspector
        subject={{
          id: "12345678-aaaa-4bbb-8ccc-1234567890ab",
          disciplineId: "d1",
          name: "Termodinâmica",
          status: "trashed",
          trashedAt: "2026-12-01T12:00:00Z",
          trashBatchId: "B1",
        }}
        parentDisciplineName="Física"
        isParentTrashed={true}
        clock={fixedClock}
      />,
    );

    expect(screen.getByText(/Prazo encerrado/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      /disciplina pai também está na lixeira/i,
    );
  });

  it("shows retry button on partial failure in DisciplinesPage and recovers tree on click", async () => {
    const user = userEvent.setup();
    let subjectCalls = 0;

    const store = createDisciplinesStore(
      {
        create: async () => {
          throw new Error("unused");
        },
        rename: async () => {
          throw new Error("unused");
        },
        trash: async () => {
          throw new Error("unused");
        },
        restore: async () => {
          throw new Error("unused");
        },
        list: async () => activeDisciplines,
      },
      {
        list: async () => {
          subjectCalls += 1;
          if (subjectCalls === 1) {
            throw new Error("STORAGE_ERROR");
          }
          return mixedSubjectsForActiveTab.filter((s) => s.status === "active");
        },
      },
    );

    render(<DisciplinesPage store={store} clock={fixedClock} />);

    const retryButton = await screen.findByRole("button", {
      name: /Tentar novamente/i,
    });
    expect(screen.queryByText(/Nenhuma disciplina cadastrada/i)).toBeNull();

    await user.click(retryButton);

    expect((await screen.findAllByText("Álgebra")).length).toBeGreaterThan(0);
    expect(screen.getByTestId("discipline-subject-count-d-a")).toHaveTextContent("2");
  });
});
