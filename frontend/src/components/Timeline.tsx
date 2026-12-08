import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { tipOn, useApp, useTooltip } from "../context";
import { NO_ASSIGNEE, statusColor } from "../lib/constants";
import { fmtDate, relativeDue } from "../lib/dates";
import { buildTimeline } from "../lib/timeline";
import { plural } from "../lib/stats";
import { Avatar, Card, CardHead } from "./ui";

const pctOf = (v: number) => `${(v * 100).toFixed(3)}%`;

export function Timeline() {
  const { dash, today, openTask } = useApp();
  const tip = useTooltip();
  const [openOnly, setOpenOnly] = useState(false);
  const model = useMemo(() => buildTimeline(dash.tasks, today, { openOnly }), [dash.tasks, today, openOnly]);
  const count = model.groups.reduce((n, g) => n + g.bars.length, 0);
  let row = 0;

  return (
    <Card id="timeline">
      <CardHead
        title="Linha do tempo"
        subtitle="Cada barra vai do início ao prazo da tarefa. A linha roxa marca hoje."
        right={
          <label className="switch">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
            <span className="switch-track"><span /></span>
            Só em aberto
          </label>
        }
      />
      <div className="legend-inline">
        <span><i style={{ background: "var(--c-done)" }} />Concluído</span>
        <span><i style={{ background: "var(--c-progress)" }} />Em andamento</span>
        <span><i style={{ background: "var(--c-blocked)" }} />Bloqueado</span>
        <span><i style={{ background: "var(--c-notstarted)" }} />Não iniciado</span>
        <span><i className="late-swatch" />Atraso (prazo → hoje)</span>
      </div>
      {count === 0 ? (
        <div className="chart-empty">Nenhuma tarefa com datas nesta janela.</div>
      ) : (
        <div className="gantt">
          <div className="gantt-head">
            <div className="gantt-label-col">Tarefa</div>
            <div className="gantt-scale">
              {model.ticks.map((t) => (
                <span key={t.x} className={t.month ? "month" : ""} style={{ left: pctOf(t.x) }}>{t.label}</span>
              ))}
              <span className="today-tag" style={{ left: pctOf(model.todayX) }}>Hoje</span>
            </div>
          </div>
          <div className="gantt-body">
            <div className="gantt-grid" aria-hidden>
              {model.ticks.map((t) => (
                <i key={t.x} className={t.month ? "month" : ""} style={{ left: pctOf(t.x) }} />
              ))}
              <b className="today-line" style={{ left: pctOf(model.todayX) }} />
            </div>
            {model.groups.map((g) => (
              <div key={g.bucket} className="gantt-group">
                <div className="gantt-group-title">
                  {g.bucket} <small>{plural(g.bars.length, "tarefa", "tarefas")}</small>
                </div>
                {g.bars.map((b) => {
                  const t = b.task;
                  const i = row++;
                  const content = (
                    <>
                      <b>{t.title}</b>
                      {t.normalized_status} · {t.assignee || NO_ASSIGNEE}
                      <br />
                      Prazo: {fmtDate(t.due_date)}
                      {!t.completed && t.due_date ? ` (${relativeDue(t.due_date, today)})` : ""}
                      {t.completed && t.completed_at ? <><br />Concluída em {fmtDate(t.completed_at)}</> : null}
                    </>
                  );
                  return (
                    <button key={t.task_id} type="button" className="gantt-row" onClick={() => openTask(t.task_id)} {...tipOn(tip, content)}>
                      <span className="gantt-label-col">
                        <Avatar name={t.assignee || NO_ASSIGNEE} size={22} />
                        <span className={`gantt-title ${t.completed ? "done" : ""}`}>{t.title}</span>
                      </span>
                      <span className="gantt-track">
                        <motion.span
                          className={`gantt-bar ${b.clippedLeft ? "cl" : ""} ${b.clippedRight ? "cr" : ""}`}
                          style={{ left: pctOf(b.x0), width: pctOf(Math.max(0.006, b.x1 - b.x0)), background: statusColor(t.normalized_status), originX: 0 }}
                          initial={{ scaleX: 0 }}
                          whileInView={{ scaleX: 1 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.6, delay: Math.min(i * 0.025, 0.6), ease: [0.16, 1, 0.3, 1] }}
                        />
                        {b.late && (
                          <motion.span
                            className="gantt-late"
                            style={{ left: pctOf(b.late.x0), width: pctOf(Math.max(0.004, b.late.x1 - b.late.x0)), originX: 0 }}
                            initial={{ scaleX: 0 }}
                            whileInView={{ scaleX: 1 }}
                            viewport={{ once: true }}
                            transition={{ duration: 0.5, delay: 0.5 + Math.min(i * 0.025, 0.6) }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      {model.hidden > 0 && (
        <p className="hint">{plural(model.hidden, "tarefa fica", "tarefas ficam")} fora desta janela de 10 semanas ou sem datas.</p>
      )}
    </Card>
  );
}
