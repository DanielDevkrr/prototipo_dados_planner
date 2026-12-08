import { BarChart3, CalendarDays, Download, FileDown, FileText, GanttChartSquare, HelpCircle, LayoutDashboard, ListChecks, Moon, Printer, Sun, Upload, Users } from "lucide-react";
import { isReport, reportGeneratedAt } from "../lib/api";
import { useActiveSection, type Theme } from "../hooks/hooks";

const NAV = [
  { id: "overview", label: "Visão geral", icon: LayoutDashboard },
  { id: "team", label: "Equipe e categorias", icon: Users },
  { id: "timeline", label: "Linha do tempo", icon: GanttChartSquare },
  { id: "deadlines", label: "Agenda de prazos", icon: CalendarDays },
  { id: "history", label: "Evolução", icon: BarChart3 },
  { id: "tasks", label: "Atividades", icon: ListChecks },
  { id: "help", label: "Como ler o painel", icon: HelpCircle },
];
const NAV_IDS = NAV.map((n) => n.id);

export function Sidebar({ isDemo, lastLoad, theme, onToggleTheme }: {
  isDemo: boolean;
  lastLoad: string;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const active = useActiveSection(NAV_IDS);
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">D</div>
        <div>
          <strong>Devices Móveis</strong>
          <span>Portfólio · Piloto</span>
        </div>
      </div>
      <nav className="nav" aria-label="Seções">
        {NAV.map(({ id, label, icon: Icon }) => (
          <a key={id} href={`#${id}`} className={`nav-item ${active === id ? "active" : ""}`}>
            <Icon size={18} />
            {label}
          </a>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="source-pill">
          <span className={`live-dot ${isDemo ? "demo" : ""} ${isReport ? "static" : ""}`} />
          <div>
            <strong>{isReport ? "Relatório estático" : isDemo ? "Dados de demonstração" : "Dados importados"}</strong>
            <small>{lastLoad}</small>
          </div>
        </div>
        <button className="theme-toggle" type="button" onClick={onToggleTheme}>
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          {theme === "dark" ? "Tema claro" : "Tema escuro"}
        </button>
      </div>
    </aside>
  );
}

export function Topbar({ onImport }: { onImport: () => void }) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        Portfólio <span>/</span> Devices Móveis
      </div>
      <div className="top-actions">
        {isReport ? (
          <>
            <span className="report-badge">
              <FileText size={15} />
              Relatório gerado em {new Date(reportGeneratedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
            </span>
            <button className="btn btn-outline" type="button" onClick={() => window.print()} title="Imprimir ou salvar como PDF">
              <Printer size={16} />
              <span>Imprimir / PDF</span>
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-ghost" type="button" onClick={() => window.print()} title="Imprimir ou salvar como PDF">
              <Printer size={16} />
              <span>Imprimir</span>
            </button>
            <a className="btn btn-ghost" href="/api/export.csv" title="Planilha para Excel ou Power BI">
              <Download size={16} />
              <span>CSV</span>
            </a>
            <a
              className="btn btn-outline"
              href="/api/report.html"
              download
              title="Baixa um arquivo .html com tudo o que está na tela. Envie por e-mail ou Teams: abre em qualquer navegador, sem servidor."
            >
              <FileDown size={16} />
              <span>Exportar relatório</span>
            </a>
            <button className="btn btn-primary" type="button" onClick={onImport}>
              <Upload size={16} />
              <span>Importar Planner</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
