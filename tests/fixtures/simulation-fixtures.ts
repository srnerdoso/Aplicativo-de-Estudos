/**
 * StudyApp E2E Test Infrastructure - Simulation Fixtures
 */

import type { SimulationCreationInput } from '../harness/types.ts';

export const SIMULATION_FIXTURES: Record<string, SimulationCreationInput> = {
  manualLicitacoes: {
    id: 'sim-manual-lic-01',
    title: 'Simulado Rápido de Licitações (Lei 14.133)',
    mode: 'manual',
    questionIds: ['q-lic-01'],
    timeLimitSeconds: 1800, // 30 minutes
  },
  criteriaCardioExam: {
    id: 'sim-criteria-cardio-01',
    title: 'Simulado de Cardiologia Geral por Critérios',
    mode: 'criteria',
    criteria: {
      nodeRefIds: ['disc-med-cardio'],
      count: 2,
      difficulties: ['hard'],
    },
    timeLimitSeconds: 2400, // 40 minutes
  },
  recoverySimulation: {
    id: 'sim-recovery-adm-01',
    title: 'Simulado de Recuperação Direcionada: Direito Administrativo',
    mode: 'recovery',
    questionIds: ['q-lic-01'],
    timeLimitSeconds: 900, // 15 minutes
  },
};
