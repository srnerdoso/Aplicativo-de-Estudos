export const ptBr = {
  "app.name": "StudyApp",
  "nav.primaryAria": "Navegação principal",
  "nav.disciplines": "Disciplinas",
  "theme.toDark": "Modo escuro",
  "theme.toLight": "Modo claro",
  "theme.toggleAria": "Alternar tema visual",
  "sidebar.collapse": "Recolher barra lateral",
  "sidebar.expand": "Expandir barra lateral",

  "disciplines.eyebrow": "Biblioteca de conhecimento",
  "disciplines.title": "Disciplinas",
  "disciplines.subtitle":
    "Organize a estrutura principal dos seus estudos com precisão e histórico seguro.",
  "disciplines.cta.create": "Nova disciplina",
  "disciplines.tabs.active": "Ativas",
  "disciplines.tabs.trashed": "Lixeira",
  "disciplines.list.headerActive": "Disciplinas ativas",
  "disciplines.list.headerTrashed": "Itens na lixeira",
  "disciplines.status.active": "Ativa",
  "disciplines.status.trashed": "Na lixeira",
  "disciplines.meta.status": "Estado",
  "disciplines.meta.trashedAt": "Enviada em",
  "disciplines.meta.retention": "Retenção",
  "disciplines.meta.id": "Identificador",
  "disciplines.meta.none": "—",
  "disciplines.retention.daysRemaining": "{count} dias restantes",
  "disciplines.retention.oneDayRemaining": "1 dia restante",
  "disciplines.retention.expired": "Prazo encerrado",
  "disciplines.restoreFeedback.message":
    'Disciplina "{name}" restaurada.',
  "disciplines.restoreFeedback.viewInActive": "Ver em Ativas",
  "disciplines.restoreFeedback.dismissAria":
    "Dispensar aviso de restauração",
  "disciplines.actions.rename": "Renomear",
  "disciplines.actions.trash": "Mover para lixeira",
  "disciplines.actions.restore": "Restaurar",
  "disciplines.loading": "Carregando disciplinas...",
  "disciplines.loadError.title": "Não foi possível carregar as disciplinas",
  "disciplines.loadError.retry": "Tentar novamente",
  "disciplines.empty.activeTitle": "Nenhuma disciplina cadastrada",
  "disciplines.empty.activeDescription":
    "Crie sua primeira disciplina para estruturar tópicos, questões e revisões.",
  "disciplines.empty.trashedTitle": "A lixeira está vazia",
  "disciplines.empty.trashedDescription":
    "Disciplinas movidas para a lixeira ficam disponíveis para restauração por 30 dias.",
  "disciplines.inspector.emptyTitle": "Selecione uma disciplina",
  "disciplines.inspector.emptyDescription":
    "Escolha um item na lista para consultar detalhes e executar ações.",
  "disciplines.error.dismiss": "Fechar aviso",

  "disciplines.form.createTitle": "Nova disciplina",
  "disciplines.form.renameTitle": "Renomear disciplina",
  "disciplines.form.nameLabel": "Nome da disciplina",
  "disciplines.form.namePlaceholder": "Ex.: Direito Constitucional",
  "disciplines.form.cancel": "Cancelar",
  "disciplines.form.submitCreate": "Criar disciplina",
  "disciplines.form.submitRename": "Salvar alterações",
  "disciplines.form.saving": "Salvando...",
  "disciplines.form.closeAria": "Fechar janela",
  "disciplines.form.draftRestored": "Rascunho restaurado",
  "disciplines.form.discardDraft": "Descartar rascunho",

  "disciplines.trashModal.title": "Mover para a lixeira",
  "disciplines.trashModal.descriptionPrefix":
    "A disciplina será mantida na lixeira por 30 dias e poderá ser restaurada a qualquer momento dentro desse prazo:",
  "disciplines.trashModal.callout":
    "As questões vinculadas não serão apagadas. Elas permanecem ativas na sua biblioteca, apenas sem classificação.",
  "disciplines.trashModal.cancel": "Cancelar",
  "disciplines.trashModal.confirm": "Mover para lixeira",
  "disciplines.trashModal.confirming": "Movendo...",

  "subjects.tree.expand": "Expandir",
  "subjects.tree.collapse": "Recolher",
  "subjects.tree.subjectSingular": "1 assunto",
  "subjects.tree.subjectPlural": "{count} assuntos",
  "subjects.status.active": "Ativo",
  "subjects.meta.trashedAt": "Enviado em",
  "subjects.inspector.title": "Assunto",
  "subjects.inspector.parentDiscipline": "Disciplina pai",
  "subjects.inspector.unknownDiscipline": "Disciplina desconhecida",
  "subjects.inspector.parentTrashedWarning":
    "A disciplina pai também está na lixeira. Restaure ou mova o contexto conforme necessário.",

  "errors.EMPTY_NODE_NAME": "Informe um nome para a disciplina.",
  "errors.INVALID_NODE_NAME":
    "O nome contém caracteres inválidos ou de controle.",
  "errors.NODE_NAME_TOO_LONG": "O nome deve ter no máximo 120 caracteres.",
  "errors.RELOAD_AFTER_MUTATION":
    "A operação foi salva, mas não foi possível atualizar a lista. Tente recarregar a página.",
  "errors.DUPLICATE_DISCIPLINE_NAME":
    "Já existe uma disciplina ativa com esse nome.",
  "errors.DISCIPLINE_NOT_FOUND": "A disciplina selecionada não foi encontrada.",
  "errors.DISCIPLINE_NOT_ACTIVE":
    "Apenas disciplinas ativas podem ser alteradas.",
  "errors.DISCIPLINE_NOT_TRASHED":
    "Apenas disciplinas na lixeira podem ser restauradas.",
  "errors.INVALID_LIFECYCLE_TRANSITION":
    "Não foi possível concluir a mudança de estado desta disciplina.",
  "errors.GENERIC":
    "Não foi possível concluir a operação. Tente novamente em instantes.",
} as const;

export type TranslationKey = keyof typeof ptBr;
