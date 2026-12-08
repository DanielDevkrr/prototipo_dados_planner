import { motion } from "motion/react";
import { tipOn, useApp, useTooltip } from "../context";
import { statusColor } from "../lib/constants";
import { bucketProgress, openByPriority, plural, statusBreakdown, workload } from "../lib/stats";
import { Avatar, Card, CardHead, PriorityBadge } from "./ui";

/**
 * Bars grow from the baseline the first time they scroll into view. The final width is
 * set up front and only the scale animates, so printing shows full bars (see @media print).
 */
const grow = (i: number, width: string) => ({
  style: { width, originX: 0 },
  initial: { scaleX: 0 },
  whileInView: { scaleX: 1 },
  viewport: { once: true },
  transition: { duration: 0.7, delay: 0.04 * i, ease: [0.16, 1, 0.3, 1] as const },
});

export function StatusCard() {
  const { dash, setFilter } = useApp();
  const tip = useTooltip();
  const rows = statusBreakdown(dash.tasks);
  return (
    <Card>
      <CardHead title="Andamento" subtitle="Como as tarefas estão distribuídas por status" right={<span className="tag">{plural(dash.total, "tarefa", "tarefas")}</span>} />
      <div className="stack-bar" role="img" aria-label="Distribuição por status">
        {rows.map((r, i) => (
          <motion.button
            key={r.status}
            type="button"
            className="stack-seg"
            style={{ background: statusColor(r.status), flexGrow: r.count, originX: 0 }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.8, delay: 0.05 * i, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => setFilter({ status: r.status, quick: "" })}
            aria-label={`${r.status}: ${r.count}`}
            {...tipOn(tip, <><b>{r.status}</b>{plural(r.count, "tarefa", "tarefas")} · {r.pct}%</>)}
          />
        ))}
      </div>
      <div className="status-legend">
        {rows.map((r) => (
          <button key={r.status} type="button" className="legend-row" onClick={() => setFilter({ status: r.status, quick: "" })}>
            <i style={{ background: statusColor(r.status) }} />
            <span>{r.status}</span>
            <strong>{r.count}</strong>
            <span>{r.pct}%</span>
          </button>
        ))}
      </div>
    </Card>
  );
}

export function PriorityCard() {
  const { dash, setFilter } = useApp();
  const tip = useTooltip();
  const rows = openByPriority(dash.tasks);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card>
      <CardHead title="Em aberto por prioridade" subtitle="Tarefas não concluídas, na escala do Planner" />
      <div className="hbars">
        {rows.length ? rows.map((r, i) => (
          <button
            key={r.priority}
            type="button"
            className="hbar"
            onClick={() => setFilter({ priority: r.priority, quick: "open" })}
            {...tipOn(tip, <><b>{r.priority}</b>{plural(r.count, "tarefa em aberto", "tarefas em aberto")}</>)}
          >
            <span className="hbar-name"><PriorityBadge priority={r.priority} /></span>
            <span className="hbar-plot">
              <span className="hbar-track">
                <motion.span className="hbar-fill" {...grow(i, `${(r.count / max) * 100}%`)} />
              </span>
              <span className="hbar-num">{r.count}</span>
            </span>
          </button>
        )) : <div className="empty-state">Nenhuma tarefa em aberto. 🎉</div>}
      </div>
    </Card>
  );
}

export function WorkloadCard() {
  const { dash, setFilter } = useApp();
  const tip = useTooltip();
  const rows = workload(dash.tasks);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const segs = (r: (typeof rows)[number]) => [
    { n: r.done, color: "var(--c-done)", label: "Concluídas" },
    { n: r.onTrack, color: "var(--c-progress)", label: "Em aberto no prazo" },
    { n: r.late, color: "var(--c-late)", label: "Atrasadas" },
  ].filter((s) => s.n > 0);
  return (
    <Card>
      <CardHead title="Carga por responsável" subtitle="Quem está com mais tarefas — e quantas estão atrasadas" />
      <div className="legend-inline">
        <span><i style={{ background: "var(--c-done)" }} />Concluídas</span>
        <span><i style={{ background: "var(--c-progress)" }} />Em aberto no prazo</span>
        <span><i style={{ background: "var(--c-late)" }} />Atrasadas</span>
      </div>
      <div className="hbars">
        {rows.map((r, i) => (
          <button key={r.name} type="button" className="hbar hbar-person" onClick={() => setFilter({ assignee: r.name })}>
            <span className="hbar-name person">
              <Avatar name={r.name} />
              <span>
                {r.name}
                <small>{r.open} em aberto{r.late ? ` · ${plural(r.late, "atrasada", "atrasadas")}` : ""}</small>
              </span>
            </span>
            <span className="hbar-plot">
              <span className="hbar-track">
              <motion.span className="stacked" {...grow(i, `${(r.total / max) * 100}%`)}>
                {segs(r).map((s) => (
                  <span
                    key={s.label}
                    className="seg"
                    style={{ flexGrow: s.n, background: s.color }}
                    {...tipOn(tip, <><b>{r.name}</b>{s.label}: {s.n}</>)}
                  />
                ))}
              </motion.span>
              </span>
              <span className="hbar-num">{r.total}</span>
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}

export function BucketCard() {
  const { dash, setFilter } = useApp();
  const tip = useTooltip();
  const rows = bucketProgress(dash.tasks);
  return (
    <Card>
      <CardHead title="Conclusão por categoria" subtitle="Percentual concluído em cada bucket do Planner" />
      <div className="hbars">
        {rows.map((r, i) => (
          <button
            key={r.bucket}
            type="button"
            className="hbar"
            onClick={() => setFilter({ bucket: r.bucket })}
            {...tipOn(tip, <><b>{r.bucket}</b>{r.done} de {r.total} concluídas</>)}
          >
            <span className="hbar-name">
              {r.bucket}
              <small>{r.done} de {r.total} concluídas</small>
            </span>
            <span className="hbar-plot">
              <span className="hbar-track with-bg">
                <motion.span className="hbar-fill done" {...grow(i, `${r.pct}%`)} />
              </span>
              <span className="hbar-num">{r.pct}%</span>
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
