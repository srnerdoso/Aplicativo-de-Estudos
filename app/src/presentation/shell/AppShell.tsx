import React from 'react';
import { ActiveAttemptBanner, ActiveAttemptBannerProps } from './ActiveAttemptBanner';

export interface PrimaryNavItem {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly shortcut: string;
  readonly iconName: string;
}

export const PRIMARY_NAV_ITEMS: ReadonlyArray<PrimaryNavItem> = [
  {
    id: 'dashboard',
    label: 'Visão Geral',
    shortLabel: 'Início',
    shortcut: 'Alt+1',
    iconName: 'home',
  },
  {
    id: 'knowledge_questions',
    label: 'Questões & Temas',
    shortLabel: 'Questões',
    shortcut: 'Alt+2',
    iconName: 'book-open',
  },
  {
    id: 'simulations',
    label: 'Simulados',
    shortLabel: 'Provas',
    shortcut: 'Alt+3',
    iconName: 'award',
  },
  {
    id: 'analytics',
    label: 'Pontos Fracos',
    shortLabel: 'Desempenho',
    shortcut: 'Alt+4',
    iconName: 'bar-chart-2',
  },
  {
    id: 'materials_rag',
    label: 'Materiais RAG',
    shortLabel: 'Materiais',
    shortcut: 'Alt+5',
    iconName: 'file-text',
  },
  {
    id: 'ai_tutor',
    label: 'Tutor IA & Skills',
    shortLabel: 'Tutor IA',
    shortcut: 'Alt+6',
    iconName: 'cpu',
  },
  {
    id: 'lifecycle_backup',
    label: 'Lixeira & Backup',
    shortLabel: 'Lixeira',
    shortcut: 'Alt+7',
    iconName: 'archive',
  },
  {
    id: 'sync_settings',
    label: 'Sync & Ajustes',
    shortLabel: 'Ajustes',
    shortcut: 'Alt+8',
    iconName: 'settings',
  },
];

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'studyapp:sidebar-collapsed:v1';

export interface AppShellProps {
  readonly activeSection: string;
  readonly onSelectSection: (sectionId: string) => void;
  readonly activeAttempt?: Omit<ActiveAttemptBannerProps, 'className'> | null;
  readonly defaultSidebarCollapsed?: boolean;
  readonly children?: React.ReactNode;
}

function readStoredSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage quota or security errors
  }
}

function renderNavIcon(name: string): React.ReactElement {
  switch (name) {
    case 'home':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case 'book-open':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z" />
          <path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z" />
        </svg>
      );
    case 'award':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="7" />
          <polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" />
        </svg>
      );
    case 'bar-chart-2':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case 'file-text':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
      );
    case 'cpu':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <rect x="9" y="9" width="6" height="6" />
          <line x1="9" y1="1" x2="9" y2="4" />
          <line x1="15" y1="1" x2="15" y2="4" />
          <line x1="9" y1="20" x2="9" y2="23" />
          <line x1="15" y1="20" x2="15" y2="23" />
          <line x1="20" y1="9" x2="23" y2="9" />
          <line x1="20" y1="14" x2="23" y2="14" />
          <line x1="1" y1="9" x2="4" y2="9" />
          <line x1="1" y1="14" x2="4" y2="14" />
        </svg>
      );
    case 'archive':
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="21 8 21 21 3 21 3 8" />
          <rect x="1" y="3" width="22" height="5" />
          <line x1="10" y1="12" x2="14" y2="12" />
        </svg>
      );
    case 'settings':
    default:
      return (
        <svg aria-hidden="true" className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z" />
        </svg>
      );
  }
}

/**
 * Adaptive Multi-Platform AppShell.
 * Desktop: Collapsible Sidebar Rail (w-60) with Alt+1..Alt+8 shortcuts.
 * Android: Ergonomic Bottom Navigation Bar with >= 48dp touch targets (min-h-12 min-w-12).
 */
export const AppShell: React.FC<AppShellProps> = ({
  activeSection,
  onSelectSection,
  activeAttempt,
  defaultSidebarCollapsed,
  children,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState<boolean>(() =>
    defaultSidebarCollapsed !== undefined
      ? defaultSidebarCollapsed
      : readStoredSidebarCollapsed()
  );

  const handleToggleSidebar = (): void => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      writeStoredSidebarCollapsed(next);
      return next;
    });
  };

  return (
    <div
      className="min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--app-font-ui)',
      }}
    >
      {/* Desktop Sidebar Rail */}
      <nav
        aria-label="Navegação Principal Desktop"
        className={`hidden md:flex flex-col shrink-0 border-r transition-all duration-200 ${
          isSidebarCollapsed ? 'w-16' : 'w-60'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className={`p-4 border-b flex items-center ${
            isSidebarCollapsed ? 'justify-center' : 'gap-2'
          }`}
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-lg shrink-0"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            S
          </div>
          {!isSidebarCollapsed && (
            <div className="min-w-0">
              <h1 className="font-bold text-base tracking-tight leading-none truncate">StudyApp</h1>
              <p className="text-xs opacity-60 mt-0.5 truncate">Local-First Suite</p>
            </div>
          )}
        </div>

        <ul className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            const accessibleLabel = `${item.label} (${item.shortcut})`;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={accessibleLabel}
                  title={accessibleLabel}
                  className={`w-full flex items-center ${
                    isSidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600/10 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'hover:bg-slate-500/10 text-slate-700 dark:text-slate-300'
                  }`}
                  style={
                    isActive
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--accent-primary) 15%, transparent)',
                          color: 'var(--accent-primary)',
                        }
                      : undefined
                  }
                >
                  <div className="flex items-center gap-3">
                    {renderNavIcon(item.iconName)}
                    {!isSidebarCollapsed && <span>{item.label}</span>}
                  </div>
                  {!isSidebarCollapsed && (
                    <kbd className="text-[10px] font-mono opacity-50 px-1 py-0.5 rounded border border-current">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="p-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={handleToggleSidebar}
            aria-label={isSidebarCollapsed ? 'Expandir barra lateral' : 'Minimizar barra lateral'}
            aria-expanded={!isSidebarCollapsed}
            title={isSidebarCollapsed ? 'Expandir barra lateral' : 'Minimizar barra lateral'}
            className={`w-full flex items-center ${
              isSidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            } py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer hover:bg-slate-500/10`}
            style={{ color: 'var(--text-secondary)' }}
          >
            {!isSidebarCollapsed && <span>Minimizar</span>}
            <svg
              aria-hidden="true"
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {isSidebarCollapsed ? (
                <polyline points="9 18 15 12 9 6" />
              ) : (
                <polyline points="15 18 9 12 15 6" />
              )}
            </svg>
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 md:h-full md:overflow-hidden pb-16 md:pb-0">
        {/* Active Attempt Banner (RF-127) */}
        {activeAttempt && (
          <ActiveAttemptBanner
            simulationTitle={activeAttempt.simulationTitle}
            remainingSeconds={activeAttempt.remainingSeconds}
            status={activeAttempt.status}
            onResumeClick={activeAttempt.onResumeClick}
          />
        )}

        <main className="flex-1 p-4 md:p-6 overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Android / Mobile Bottom Navigation Bar (touch targets >= 48dp) */}
      <nav
        aria-label="Navegação Móvel"
        className="md:hidden fixed bottom-0 left-0 right-0 border-t z-50 flex items-center justify-around px-1"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {PRIMARY_NAV_ITEMS.slice(0, 5).map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 flex flex-col items-center justify-center min-h-[48px] min-w-[48px] py-1 transition-colors cursor-pointer ${
                isActive ? 'font-bold' : 'opacity-70'
              }`}
              style={{
                color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              {renderNavIcon(item.iconName)}
              <span className="text-[10px] tracking-tight mt-0.5">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
