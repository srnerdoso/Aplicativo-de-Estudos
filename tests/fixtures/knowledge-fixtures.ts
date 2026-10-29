/**
 * StudyApp E2E Test Infrastructure - Knowledge Tree Fixtures
 */

export const KNOWLEDGE_FIXTURES = {
  disciplines: {
    direitoAdm: {
      id: 'disc-dir-adm',
      name: 'Direito Administrativo',
      description: 'Regime jurídico administrativo, licitações e atos administrativos.',
    },
    cardiologia: {
      id: 'disc-med-cardio',
      name: 'Cardiologia Clínica',
      description: 'Fisiologia cardiovascular, arritmias, insuficiência cardíaca e coronariopatias.',
    },
    engenhariaSoftware: {
      id: 'disc-eng-soft',
      name: 'Engenharia de Software',
      description: 'Arquitetura de sistemas, DDD, microsserviços e padrões de projeto.',
    },
  },
  subjects: {
    licitacoes: {
      id: 'subj-licitacoes-14133',
      disciplineId: 'disc-dir-adm',
      name: 'Lei de Licitações 14.133',
      prerequisiteIds: [] as string[],
    },
    contratosAdm: {
      id: 'subj-contratos-adm',
      disciplineId: 'disc-dir-adm',
      name: 'Contratos Administrativos',
      prerequisiteIds: ['subj-licitacoes-14133'],
    },
    insuficienciaCardiaca: {
      id: 'subj-ic-cardio',
      disciplineId: 'disc-med-cardio',
      name: 'Insuficiência Cardíaca Congestiva',
      prerequisiteIds: [] as string[],
    },
    arritmias: {
      id: 'subj-arritmias-cardio',
      disciplineId: 'disc-med-cardio',
      name: 'Arritmias Ventriculares e Supraventriculares',
      prerequisiteIds: [] as string[],
    },
  },
  subtopics: {
    dialogoCompetitivo: {
      id: 'sub-dialogo-competitivo',
      subjectId: 'subj-licitacoes-14133',
      name: 'Diálogo Competitivo',
    },
    criteriosJulgamento: {
      id: 'sub-criterios-julgamento',
      subjectId: 'subj-licitacoes-14133',
      parentSubtopicId: 'sub-dialogo-competitivo',
      name: 'Critérios de Julgamento no Diálogo',
    },
    tratamentoFarmacologicoIC: {
      id: 'sub-ic-farmaco',
      subjectId: 'subj-ic-cardio',
      name: 'Tratamento com IECA/BRA e Betabloqueadores',
    },
  },
};
