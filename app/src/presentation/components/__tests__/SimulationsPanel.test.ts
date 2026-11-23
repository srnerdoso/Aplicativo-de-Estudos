import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  SimulationsPanel,
  executeStartSimulationAttempt,
} from '../SimulationsPanel';
import { SimulationDto } from '../../../application/simulation/SimulationApplicationService';

function makeSimulation(id: string, title: string): SimulationDto {
  return {
    id,
    title,
    description: '',
    mode: 'manual',
    questionIds: ['q-1'],
    correctionTiming: 'on_finish',
    timeLimitSeconds: null,
    lifecycleStatus: 'active',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-01T10:00:00.000Z',
  } as SimulationDto;
}

describe('SimulationsPanel startAttempt loading & error alert (Issue #35)', () => {
  it('disables Iniciar Tentativa button and shows Iniciando... when startingSimulationId is active', () => {
    const html = renderToStaticMarkup(
      React.createElement(SimulationsPanel, {
        simulations: [makeSimulation('sim-1', 'Simulado Constitucional')],
        activeAttempt: null,
        activeAttempts: [],
        disciplines: [],
        questions: [],
        onCreateSimulation: vi.fn(),
        onStartAttempt: vi.fn(),
        onSwitchAttempt: vi.fn(),
        initialStartingSimulationId: 'sim-1',
      })
    );

    expect(html).toContain('Iniciando...');
    expect(html).toContain('disabled=""');
  });

  it('renders an accessible role="alert" when startAttemptError is present', () => {
    const html = renderToStaticMarkup(
      React.createElement(SimulationsPanel, {
        simulations: [makeSimulation('sim-1', 'Simulado Constitucional')],
        activeAttempt: null,
        activeAttempts: [],
        disciplines: [],
        questions: [],
        onCreateSimulation: vi.fn(),
        onStartAttempt: vi.fn(),
        onSwitchAttempt: vi.fn(),
        initialStartAttemptError: 'Simulado sem questões elegíveis (A-01).',
      })
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Simulado sem questões elegíveis (A-01).');
  });

  it('prevents double-click and captures rejection error in executeStartSimulationAttempt', async () => {
    const setStarting = vi.fn();
    const setError = vi.fn();
    const onStartAttempt = vi.fn().mockRejectedValue(new Error('Erro de invariante A-01'));

    // Already starting -> should no-op
    await executeStartSimulationAttempt('sim-1', 'sim-1', onStartAttempt, {
      setStartingSimulationId: setStarting,
      setStartAttemptError: setError,
    });
    expect(onStartAttempt).not.toHaveBeenCalled();

    // Not starting -> should set starting, clear error, call onStartAttempt, capture error, and reset starting
    await executeStartSimulationAttempt('sim-1', null, onStartAttempt, {
      setStartingSimulationId: setStarting,
      setStartAttemptError: setError,
    });

    expect(onStartAttempt).toHaveBeenCalledTimes(1);
    expect(onStartAttempt).toHaveBeenCalledWith('sim-1');
    expect(setStarting).toHaveBeenNthCalledWith(1, 'sim-1');
    expect(setError).toHaveBeenNthCalledWith(1, null);
    expect(setError).toHaveBeenNthCalledWith(2, 'Erro de invariante A-01');
    expect(setStarting).toHaveBeenLastCalledWith(null);
  });
});

describe('SimulationsPanel edit simulation UI (Issue #47)', () => {
  it('renders an Editar button for each simulation when onUpdateSimulation is provided', () => {
    const html = renderToStaticMarkup(
      React.createElement(SimulationsPanel, {
        simulations: [makeSimulation('sim-1', 'Simulado Constitucional')],
        activeAttempt: null,
        activeAttempts: [],
        disciplines: [],
        questions: [],
        onCreateSimulation: vi.fn(),
        onUpdateSimulation: vi.fn(),
        onStartAttempt: vi.fn(),
        onSwitchAttempt: vi.fn(),
      })
    );

    expect(html).toContain('aria-label="Editar simulado Simulado Constitucional"');
    expect(html).toContain('>Editar<');
  });

  it('pre-populates form in edit mode with Salvar Alterações and Cancelar buttons when initialEditingSimulationId is set', () => {
    const sim: SimulationDto = {
      ...makeSimulation('sim-edit-1', 'Simulado Administrativo'),
      correctionTiming: 'after_each_question',
      timeLimitSeconds: 1800,
    };

    const html = renderToStaticMarkup(
      React.createElement(SimulationsPanel, {
        simulations: [sim],
        activeAttempt: null,
        activeAttempts: [],
        disciplines: [],
        questions: [],
        onCreateSimulation: vi.fn(),
        onUpdateSimulation: vi.fn(),
        onStartAttempt: vi.fn(),
        onSwitchAttempt: vi.fn(),
        initialEditingSimulationId: 'sim-edit-1',
      })
    );

    expect(html).toContain('Editar Simulado');
    expect(html).toContain('Modo edição');
    expect(html).toContain('value="Simulado Administrativo"');
    expect(html).toContain('value="30"');
    expect(html).toContain('Salvar Alterações');
    expect(html).toContain('Cancelar');
  });
});
