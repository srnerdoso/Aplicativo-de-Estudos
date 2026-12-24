import React, { useEffect } from "react";
import { t } from "../i18n/t";
import { ThemeMode } from "../stores/disciplines-store";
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
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(max-width: 1023px)");
    onSetSidebarCollapsed(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      onSetSidebarCollapsed(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, [onSetSidebarCollapsed]);

  const themeLabel =
    theme === "light" ? t("theme.toDark") : t("theme.toLight");
  const ThemeIcon = theme === "light" ? MoonIcon : SunIcon;
  const sidebarToggleLabel = sidebarCollapsed
    ? t("sidebar.expand")
    : t("sidebar.collapse");
  const SidebarToggleIcon = sidebarCollapsed
    ? PanelLeftOpenIcon
    : PanelLeftCloseIcon;
  const sidebarClassName = sidebarCollapsed
    ? "app-sidebar app-sidebar--collapsed"
    : "app-sidebar";

  return (
    <div className="app-shell">
      <header className="app-mobile-header">
        <div className="app-mobile-brand">
          <span className="app-brand-mark">
            <BrandMarkIcon size={16} />
          </span>
          <span className="app-brand-name">{t("app.name")}</span>
        </div>
        <button
          type="button"
          className="app-mobile-theme-btn"
          onClick={onToggleTheme}
          aria-label={t("theme.toggleAria")}
          title={themeLabel}
        >
          <ThemeIcon size={16} />
        </button>
      </header>

      <aside className={sidebarClassName}>
        <div>
          <div className="app-brand">
            <div className="app-brand-identity">
              <span className="app-brand-mark">
                <BrandMarkIcon size={16} />
              </span>
              <span className="app-brand-name">{t("app.name")}</span>
            </div>
            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={onToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-controls="app-sidebar-nav"
              aria-label={sidebarToggleLabel}
              title={sidebarToggleLabel}
            >
              <SidebarToggleIcon size={16} />
            </button>
          </div>

          <nav
            id="app-sidebar-nav"
            className="app-nav"
            aria-label={t("app.name")}
          >
            <button
              type="button"
              className="app-nav-item app-nav-item--active"
              aria-current="page"
              aria-label={t("nav.disciplines")}
              title={t("nav.disciplines")}
            >
              <BooksIcon size={18} />
              <span className="app-nav-label">{t("nav.disciplines")}</span>
            </button>
          </nav>
        </div>

        <div className="app-sidebar-footer">
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
            aria-label={t("theme.toggleAria")}
            title={themeLabel}
          >
            <ThemeIcon size={16} />
            <span className="theme-toggle-label">{themeLabel}</span>
          </button>
        </div>
      </aside>

      <main className="app-main">{children}</main>

      <nav className="app-mobile-nav" aria-label={t("app.name")}>
        <button
          type="button"
          className="app-mobile-nav-item"
          aria-current="page"
        >
          <BooksIcon size={18} />
          <span>{t("nav.disciplines")}</span>
        </button>
      </nav>
    </div>
  );
}
