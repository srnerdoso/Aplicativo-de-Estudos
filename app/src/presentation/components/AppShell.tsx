import React, { useEffect, useRef } from "react";
import { t } from "../i18n/t";
import { cn } from "../lib/cn";
import {
  SIDEBAR_COLLAPSE_MEDIA_QUERY,
  ThemeMode,
} from "../stores/disciplines-store";
import {
  BooksIcon,
  BrandMarkIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SunIcon,
} from "./Icons";

interface AppShellProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly sidebarCollapsed: boolean;
  readonly onToggleSidebar: () => void;
  readonly onSetSidebarCollapsed: (collapsed: boolean) => void;
  readonly children: React.ReactNode;
}

export function AppShell({
  theme,
  onToggleTheme,
  sidebarCollapsed,
  onToggleSidebar,
  onSetSidebarCollapsed,
  children,
}: AppShellProps) {
  const onSetSidebarCollapsedRef = useRef(onSetSidebarCollapsed);

  useEffect(() => {
    onSetSidebarCollapsedRef.current = onSetSidebarCollapsed;
  }, [onSetSidebarCollapsed]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia(SIDEBAR_COLLAPSE_MEDIA_QUERY);

    const handleChange = (event: MediaQueryListEvent) => {
      onSetSidebarCollapsedRef.current(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  const themeLabel =
    theme === "light" ? t("theme.toDark") : t("theme.toLight");
  const ThemeIcon = theme === "light" ? MoonIcon : SunIcon;
  const sidebarToggleLabel = sidebarCollapsed
    ? t("sidebar.expand")
    : t("sidebar.collapse");
  const SidebarToggleIcon = sidebarCollapsed
    ? PanelLeftOpenIcon
    : PanelLeftCloseIcon;

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-clip bg-bg-primary pt-[var(--mobile-header-height)] pb-[var(--mobile-nav-height)] text-text-primary md:flex-row md:pt-0 md:pb-0">
      <header className="fixed top-0 right-0 left-0 z-40 flex h-[var(--mobile-header-height)] items-center justify-between border-b border-border-hairline bg-bg-surface px-4 md:hidden">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-bg-elevated text-accent-structural">
            <BrandMarkIcon size={16} />
          </span>
          <span className="font-serif text-[19px] font-medium tracking-[-0.01em] text-text-primary">
            {t("app.name")}
          </span>
        </div>
        <button
          type="button"
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-sm border border-border-hairline bg-bg-elevated text-text-primary"
          onClick={onToggleTheme}
          aria-label={t("theme.toggleAria")}
          title={themeLabel}
        >
          <ThemeIcon size={16} />
        </button>
      </header>

      <div
        id="app-sidebar"
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col justify-between overflow-x-hidden overflow-y-auto border-r border-border-hairline bg-bg-surface transition-[width] duration-[160ms] ease-[ease] motion-reduce:transition-none md:flex",
          sidebarCollapsed
            ? "w-[var(--rail-width)] items-center px-[10px] py-4"
            : "w-[var(--sidebar-width)] px-4 py-5",
        )}
      >
        <div>
          <div
            className={cn(
              "mb-4 flex items-center border-b border-border-hairline",
              sidebarCollapsed
                ? "w-full flex-col justify-center gap-[10px] px-0 pt-1 pb-4"
                : "justify-between gap-2 px-2 pt-1 pb-5",
            )}
          >
            <div
              className={cn(
                "flex min-w-0 items-center gap-[10px]",
                sidebarCollapsed && "justify-center",
              )}
            >
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-bg-elevated text-accent-structural">
                <BrandMarkIcon size={16} />
              </span>
              <span
                className={cn(
                  "whitespace-nowrap font-serif text-[19px] font-medium tracking-[-0.01em] text-text-primary",
                  sidebarCollapsed && "hidden",
                )}
              >
                {t("app.name")}
              </span>
            </div>
            <button
              type="button"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-border-hairline bg-transparent p-0 text-text-secondary hover:border-border-strong hover:bg-bg-elevated hover:text-text-primary"
              onClick={onToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-controls="app-sidebar"
              aria-label={sidebarToggleLabel}
              title={sidebarToggleLabel}
            >
              <SidebarToggleIcon size={16} />
            </button>
          </div>

          <nav
            id="app-sidebar-nav"
            className={cn(
              "flex flex-col gap-1",
              sidebarCollapsed && "w-full items-center",
            )}
            aria-label={t("nav.primaryAria")}
          >
            <button
              type="button"
              className={cn(
                "relative flex w-full cursor-pointer items-center gap-[10px] rounded-sm border border-border-hairline border-l-[length:var(--bar-width)] border-l-accent-structural bg-bg-elevated text-left text-[14px] font-medium text-text-primary hover:bg-bg-elevated hover:text-text-primary",
                sidebarCollapsed
                  ? "justify-center p-[10px] pl-[7px]"
                  : "py-[10px] pr-3 pl-[9px]",
              )}
              aria-current="page"
              aria-label={t("nav.disciplines")}
              title={t("nav.disciplines")}
            >
              <BooksIcon size={18} />
              <span
                className={sidebarCollapsed ? "hidden" : "whitespace-nowrap"}
              >
                {t("nav.disciplines")}
              </span>
            </button>
          </nav>
        </div>

        <div className="border-t border-border-hairline pt-4">
          <button
            type="button"
            className={cn(
              "flex w-full cursor-pointer items-center gap-[10px] rounded-sm border border-border-hairline bg-bg-elevated text-[13px] font-medium text-text-secondary hover:border-border-strong hover:text-text-primary",
              sidebarCollapsed ? "justify-center p-[10px]" : "px-3 py-[9px]",
            )}
            onClick={onToggleTheme}
            aria-label={t("theme.toggleAria")}
            title={themeLabel}
          >
            <ThemeIcon size={16} />
            <span className={sidebarCollapsed ? "hidden" : "whitespace-nowrap"}>
              {themeLabel}
            </span>
          </button>
        </div>
      </div>

      <main className="flex min-w-0 flex-1 flex-col">{children}</main>

      <nav
        className="fixed right-0 bottom-0 left-0 z-40 flex h-[var(--mobile-nav-height)] items-center justify-around border-t border-border-hairline bg-bg-surface md:hidden"
        aria-label={t("nav.primaryAria")}
      >
        <button
          type="button"
          className="flex cursor-pointer flex-col items-center justify-center gap-[3px] border-0 border-t-[3px] border-t-accent-structural bg-transparent px-[18px] py-[6px] text-[11px] font-medium text-text-primary"
          aria-current="page"
        >
          <BooksIcon size={18} />
          <span>{t("nav.disciplines")}</span>
        </button>
      </nav>
    </div>
  );
}
