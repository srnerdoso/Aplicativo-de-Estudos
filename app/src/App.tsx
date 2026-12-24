import { AppShell } from "./presentation/components/AppShell";
import { DisciplinesPage } from "./presentation/components/DisciplinesPage";
import { getDisciplinesStore } from "./presentation/composition/disciplines-runtime";

export default function App() {
  const store = getDisciplinesStore();
  const theme = store((state) => state.theme);
  const toggleTheme = store((state) => state.toggleTheme);

  return (
    <AppShell theme={theme} onToggleTheme={toggleTheme}>
      <DisciplinesPage store={store} />
    </AppShell>
  );
}
