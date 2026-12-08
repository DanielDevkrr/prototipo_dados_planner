import { useCallback, useMemo, useState } from "react";
import { AppContext, TooltipProvider, type AppContextValue } from "./context";
import { useDashboardData, useTheme } from "./hooks/hooks";
import { EMPTY_FILTERS } from "./lib/stats";
import { isReport } from "./lib/api";
import type { Filters } from "./types";
import { Sidebar, Topbar } from "./components/Shell";
import { DemoBanner, Hero } from "./components/Hero";
import { Kpis } from "./components/Kpis";
import { BucketCard, PriorityCard, StatusCard, WorkloadCard } from "./components/Breakdowns";
import { Timeline } from "./components/Timeline";
import { Agenda } from "./components/Agenda";
import { Evolution } from "./components/Evolution";
import { TasksSection } from "./components/Tasks";
import { TaskDrawer } from "./components/TaskDrawer";
import { ImportDialog } from "./components/ImportDialog";
import { Help } from "./components/Help";

function Loading({ error }: { error: string }) {
  return (
    <div className="loading">
      {error ? (
        <>
          <strong>Ops!</strong>
          <p>{error}</p>
          <button className="btn btn-primary" type="button" onClick={() => location.reload()}>Tentar de novo</button>
        </>
      ) : (
        <>
          <div className="brand-mark pulse">D</div>
          <p>Carregando o painel…</p>
        </>
      )}
    </div>
  );
}

export default function App() {
  const { dash, history, error, reload } = useDashboardData();
  const [theme, toggleTheme] = useTheme();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const setFilter = useCallback((patch: Partial<Filters>, scroll = true) => {
    setFilters((f) => ({ ...f, ...patch }));
    if (scroll) requestAnimationFrame(() => document.getElementById("tasks")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);

  const onImported = useCallback(async () => {
    setFilters(EMPTY_FILTERS);
    await reload();
  }, [reload]);

  const ctx = useMemo<AppContextValue | null>(
    () => (dash ? { dash, history, today: dash.as_of, filters, setFilter, openTask: setOpenTaskId } : null),
    [dash, history, filters, setFilter],
  );

  if (!dash || !ctx) return <Loading error={error} />;

  const last = dash.imports[0];
  const lastLoad = last
    ? `Carga: ${new Date(last.imported_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
    : "—";
  const openTask = dash.tasks.find((t) => t.task_id === openTaskId) ?? null;

  return (
    <AppContext.Provider value={ctx}>
      <TooltipProvider>
        <Sidebar isDemo={dash.is_demo} lastLoad={lastLoad} theme={theme} onToggleTheme={toggleTheme} />
        <main className="main">
          <Topbar onImport={() => setImportOpen(true)} />
          {dash.is_demo && !isReport && <DemoBanner onImport={() => setImportOpen(true)} />}
          <Hero />
          <Kpis />
          <div className="grid-2">
            <StatusCard />
            <PriorityCard />
          </div>
          <div className="grid-2" id="team">
            <WorkloadCard />
            <BucketCard />
          </div>
          <Timeline />
          <Agenda />
          <Evolution />
          <TasksSection />
          <Help />
          <footer>
            <span>Devices Móveis · Piloto de gestão</span>
            <span>React · FastAPI · SQLite · Dados locais</span>
          </footer>
        </main>
        <TaskDrawer task={openTask} onClose={() => setOpenTaskId(null)} />
        {!isReport && <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={onImported} />}
      </TooltipProvider>
    </AppContext.Provider>
  );
}
