import React, { useEffect } from "react";
import { t } from "../i18n/t";
import { ThemeMode } from "../stores/disciplines-store";
import { BooksIcon, BrandMarkIcon, MoonIcon, SunIcon } from "./Icons";

interface AppShellProps {
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly children: React.ReactNode;
}

export function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const themeLabel =
    theme === "light" ? t("theme.toDark") : t("theme.toLight");
  const ThemeIcon = theme === "light" ? MoonIcon : SunIcon;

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

      <aside className="app-sidebar">
        <div>
          <div className="app-brand">
            <span className="app-brand-mark">
              <BrandMarkIcon size={16} />
            </span>
            <span className="app-brand-name">{t("app.name")}</span>
          </div>

          <nav className="app-nav" aria-label={t("app.name")}>
            <button
              type="button"
              className="app-nav-item app-nav-item--active"
              aria-current="page"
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
