import { AppShell } from "./presentation/components/AppShell";
import { DisciplinesPage } from "./presentation/components/DisciplinesPage";
import { getDisciplinesStore } from "./presentation/composition/disciplines-runtime";

export default function App() {
  const store = getDisciplinesStore();
  const theme = store((state) => state.theme);
  const toggleTheme = store((state) => state.toggleTheme);
  const sidebarCollapsed = store((state) => state.sidebarCollapsed);
  const toggleSidebar = store((state) => state.toggleSidebar);
  const setSidebarCollapsed = store((state) => state.setSidebarCollapsed);

  return (
    <AppShell
      theme={theme}
      onToggleTheme={toggleTheme}
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={toggleSidebar}
      onSetSidebarCollapsed={setSidebarCollapsed}
    >
      <DisciplinesPage store={store} />
    </AppShell>
  );
}
