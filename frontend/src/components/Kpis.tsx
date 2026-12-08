import { motion } from "motion/react";
import { AlarmClock, Ban, CheckCircle2, CircleDashed, Layers, TimerOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { tipOn, useApp, useTooltip } from "../context";
import { kpiDelta, kpiSeries, type KpiKey } from "../lib/stats";
import type { QuickFilter } from "../types";
import { AnimatedNumber, Delta, Sparkline } from "./ui";

interface KpiDef {
  label: string;
  help: string;
  icon: LucideIcon;
  color: string;
  value: number;
  foot: string;
  history?: KpiKey;
  goodWhen: "up" | "down" | "none";
  quick?: QuickFilter;
  status?: string;
}

export function Kpis() {
  const { dash, history, filters, setFilter } = useApp();
  const tip = useTooltip();
  const defs: KpiDef[] = [
    { label: "Tarefas no plano", help: "Todas as tarefas da última exportação do Planner.", icon: Layers, color: "var(--ink-2)",
      value: dash.total, foot: "Total importado", history: "total", goodWhen: "none" },
    { label: "Em aberto", help: "Tarefas ainda não concluídas: não iniciadas, em andamento ou bloqueadas.", icon: CircleDashed,
      color: "var(--c-progress)", value: dash.active, foot: "Ainda não concluídas", history: "open", goodWhen: "none", quick: "open" },
    { label: "Concluídas", help: "Progresso “Concluída” no Planner ou data de conclusão preenchida.", icon: CheckCircle2,
      color: "var(--c-done)", value: dash.completed, foot: `${dash.completion_pct}% do total`, history: "completed", goodWhen: "up", status: "Concluído" },
    { label: "Atrasadas", help: "Não concluídas e com o prazo (Data de conclusão no Planner) antes de hoje.", icon: TimerOff,
      color: "var(--c-late)", value: dash.overdue, foot: "Prazo já venceu", history: "overdue", goodWhen: "down", quick: "overdue" },
    { label: "Bloqueadas", help: "Não concluídas e com rótulo ou status “Bloqueado”/“Impedido”.", icon: Ban,
      color: "var(--c-blocked)", value: dash.blocked, foot: "Rótulo “Bloqueado”", history: "blocked", goodWhen: "down", status: "Bloqueado" },
    { label: "Vencem em 7 dias", help: "Não concluídas com prazo entre hoje e os próximos 7 dias.", icon: AlarmClock,
      color: "var(--c-soon)", value: dash.due_soon, foot: "Prazo se aproximando", goodWhen: "none", quick: "soon" },
  ];

  const isActive = (k: KpiDef) =>
    filters.quick ? k.quick === filters.quick : !!filters.status && k.status === filters.status;

  return (
    <>
      <div className="kpi-grid">
        {defs.map((k, i) => {
          const delta = k.history ? kpiDelta(dash, history, k.history) : null;
          const series = k.history ? kpiSeries(history, k.history) : [];
          const active = isActive(k);
          const Icon = k.icon;
          return (
            <motion.button
              key={k.label}
              type="button"
              className={`kpi ${active ? "active" : ""}`}
              style={{ "--kpi-color": k.color } as React.CSSProperties}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.98 }}
              onClick={() =>
                setFilter(active || (!k.quick && !k.status) ? { quick: "", status: "" } : { quick: k.quick ?? "", status: k.status ?? "" })
              }
              {...tipOn(tip, k.help)}
            >
              <span className="kpi-top">
                <span className="kpi-icon"><Icon size={16} /></span>
                <span className="kpi-label">{k.label}</span>
              </span>
              <span className="kpi-mid">
                <span className="kpi-value"><AnimatedNumber value={k.value} /></span>
                <Sparkline values={series} color={k.color} />
              </span>
              <span className="kpi-foot">
                {delta ? <Delta value={delta.value} since={delta.since} goodWhen={k.goodWhen} /> : <span>{k.foot}</span>}
              </span>
            </motion.button>
          );
        })}
      </div>
      <p className="hint">Dica: clique em um indicador, barra ou legenda para filtrar a lista de atividades.</p>
    </>
  );
}
