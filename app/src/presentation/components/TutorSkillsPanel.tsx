import React, { FormEvent, useState } from 'react';
import {
  Skill,
  SpecialistAgentRole,
  ToolExecutionGuard,
} from '../../domain/ai/AiDomainModels';

export interface TutorSkillsPanelProps {
  skills: ReadonlyArray<Skill>;
  isLoading: boolean;
  error: string | null;
  onToggleEnabled: (skillId: string, enabled: boolean) => Promise<void>;
  onRegisterSkill: (input: {
    name: string;
    slug: string;
    description: string;
    targetAgent: SpecialistAgentRole;
    systemPromptTemplate: string;
    allowedTools: ReadonlyArray<string>;
  }) => Promise<void>;
}

const AGENT_LABELS: Record<SpecialistAgentRole, string> = {
  tutor: 'Tutor Pedagógico',
  question_generator: 'Gerador de Questões',
  open_answer_grader: 'Corretor de Dissertativas',
  performance_analyst: 'Analista de Desempenho',
  rag_researcher: 'Pesquisador RAG',
};

const AGENT_ROLES: ReadonlyArray<SpecialistAgentRole> = [
  'tutor',
  'performance_analyst',
  'question_generator',
  'open_answer_grader',
  'rag_researcher',
];

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const TutorSkillsPanel: React.FC<TutorSkillsPanelProps> = ({
  skills,
  isLoading,
  error,
  onToggleEnabled,
  onRegisterSkill,
}) => {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [targetAgent, setTargetAgent] = useState<SpecialistAgentRole>('tutor');
  const [systemPromptTemplate, setSystemPromptTemplate] = useState('');
  const [selectedTools, setSelectedTools] = useState<string[]>(['search_documents']);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [expandedPromptId, setExpandedPromptId] = useState<string | null>(null);

  const activeCount = skills.filter((s) => s.enabled).length;

  const handleToggleTool = (tool: string) => {
    setSelectedTools((prev) =>
      prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool],
    );
  };

  const handleToggleSkill = async (skill: Skill) => {
    setTogglingId(skill.id);
    try {
      await onToggleEnabled(skill.id, !skill.enabled);
    } catch {
      // Error surfaced via props.error
    } finally {
      setTogglingId(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !slug.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onRegisterSkill({
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim(),
        targetAgent,
        systemPromptTemplate: systemPromptTemplate.trim(),
        allowedTools: selectedTools,
      });
      setName('');
      setSlug('');
      setSlugTouched(false);
      setDescription('');
      setTargetAgent('tutor');
      setSystemPromptTemplate('');
      setSelectedTools(['search_documents']);
    } catch {
      // Error surfaced via props.error
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
      >
        <div>
          <h3 className="font-semibold text-sm">Catálogo de Skills Pedagógicas</h3>
          <p className="text-xs opacity-75">
            Skills definem comportamento especializado e ferramentas autorizadas (AI-06 / AI-07).
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold">
          <span
            className="px-2.5 py-1 rounded-full border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Total: {skills.length}
          </span>
          <span
            className="px-2.5 py-1 rounded-full"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            Ativas: {activeCount}
          </span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-lg border text-xs font-medium"
          style={{
            borderColor: 'var(--status-danger)',
            color: 'var(--status-danger)',
            backgroundColor: 'var(--bg-elevated)',
          }}
        >
          {error}
        </div>
      )}

      {/* Skills list */}
      {isLoading ? (
        <div
          className="p-6 rounded-xl border text-center text-sm opacity-75"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          Carregando skills...
        </div>
      ) : skills.length === 0 ? (
        <div
          className="p-6 rounded-xl border text-center text-sm opacity-75"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          Nenhuma skill registrada. Crie uma nova skill customizada abaixo.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {skills.map((skill) => {
            const isExpanded = expandedPromptId === skill.id;
            return (
              <article
                key={skill.id}
                className="p-4 rounded-xl border flex flex-col justify-between gap-3"
                style={{
                  borderColor: 'var(--border-subtle)',
                  opacity: skill.enabled ? 1 : 0.72,
                }}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-sm">{skill.name}</h4>
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase border"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          {skill.isBuiltin ? 'Builtin' : 'Custom'}
                        </span>
                      </div>
                      <p className="text-xs font-mono opacity-70">{skill.slug}</p>
                    </div>
                    <button
                      type="button"
                      disabled={togglingId === skill.id}
                      aria-pressed={skill.enabled}
                      onClick={() => void handleToggleSkill(skill)}
                      className="px-3 py-1 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50 shrink-0"
                      style={
                        skill.enabled
                          ? {
                              backgroundColor: 'var(--status-success)',
                              color: 'var(--status-success-fg)',
                              borderColor: 'var(--status-success)',
                            }
                          : {
                              borderColor: 'var(--border-subtle)',
                            }
                      }
                    >
                      {skill.enabled ? 'Ativa' : 'Inativa'}
                    </button>
                  </div>

                  {skill.description && (
                    <p className="text-xs opacity-85 leading-relaxed">{skill.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span
                      className="px-2 py-0.5 rounded text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      Agente: {AGENT_LABELS[skill.manifest.targetAgent] ?? skill.manifest.targetAgent}
                    </span>
                    {skill.manifest.allowedTools.map((tool) => (
                      <span
                        key={tool}
                        className="px-2 py-0.5 rounded text-[11px] font-mono border"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => setExpandedPromptId(isExpanded ? null : skill.id)}
                    className="text-xs font-semibold underline cursor-pointer opacity-80 hover:opacity-100"
                  >
                    {isExpanded ? 'Ocultar template de prompt' : 'Ver template de prompt'}
                  </button>
                  {isExpanded && (
                    <pre
                      className="mt-2 p-2.5 rounded text-xs font-mono whitespace-pre-wrap overflow-x-auto"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      {skill.manifest.systemPromptTemplate}
                    </pre>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* New custom skill form */}
      <form
        onSubmit={handleSubmit}
        className="p-5 rounded-xl border space-y-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h3 className="font-semibold text-base">Nova Skill Customizada</h3>
          <p className="text-xs opacity-75 mt-0.5">
            Ferramentas são restritas ao catálogo fechado autorizado (AI-06).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="skill-name-input" className="block text-xs font-semibold uppercase opacity-75">
              Nome
            </label>
            <input
              id="skill-name-input"
              type="text"
              required
              value={name}
              onChange={(e) => {
                const nextName = e.target.value;
                setName(nextName);
                if (!slugTouched) {
                  setSlug(slugify(nextName));
                }
              }}
              placeholder="Ex.: Revisão de Jurisprudência"
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="skill-slug-input" className="block text-xs font-semibold uppercase opacity-75">
              Slug
            </label>
            <input
              id="skill-slug-input"
              type="text"
              required
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              placeholder="revisao-jurisprudencia"
              className="w-full px-3 py-2 rounded-md border text-sm font-mono bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="skill-desc-input" className="block text-xs font-semibold uppercase opacity-75">
              Descrição
            </label>
            <input
              id="skill-desc-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreva quando e como esta skill ajuda nos estudos."
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="skill-agent-select" className="block text-xs font-semibold uppercase opacity-75">
              Agente Especialista
            </label>
            <select
              id="skill-agent-select"
              value={targetAgent}
              onChange={(e) => setTargetAgent(e.target.value as SpecialistAgentRole)}
              className="w-full px-3 py-2 rounded-md border text-sm"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {AGENT_ROLES.map((role) => (
                <option key={role} value={role}>
                  {AGENT_LABELS[role]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="skill-prompt-textarea" className="block text-xs font-semibold uppercase opacity-75">
            Template de Prompt do Sistema
          </label>
          <textarea
            id="skill-prompt-textarea"
            rows={3}
            value={systemPromptTemplate}
            onChange={(e) => setSystemPromptTemplate(e.target.value)}
            placeholder="Instruções pedagógicas para o agente..."
            className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
            style={{ borderColor: 'var(--border-subtle)' }}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase opacity-75">
            Ferramentas Permitidas (Catálogo Fechado)
          </legend>
          <div className="flex flex-wrap gap-3">
            {ToolExecutionGuard.ALLOWED_TOOLS.map((tool) => (
              <label key={tool} className="inline-flex items-center gap-1.5 text-xs font-mono cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTools.includes(tool)}
                  onChange={() => handleToggleTool(tool)}
                />
                <span>{tool}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting || !name.trim() || !slug.trim()}
            className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            {isSubmitting ? 'Registrando...' : 'Registrar Skill'}
          </button>
        </div>
      </form>
    </div>
  );
};
