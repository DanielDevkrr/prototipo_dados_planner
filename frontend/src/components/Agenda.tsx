import { motion } from "motion/react";
import { useApp } from "../context";
import { NO_ASSIGNEE } from "../lib/constants";
import { MONTHS, parseIso, relativeDue } from "../lib/dates";
import { agenda } from "../lib/stats";
import type { QuickFilter, Task } from "../types";
import { Avatar, Card, CardHead } from "./ui";

const COLUMNS: Array<{ key: "late" | "soon" | "later"; title: string; quick: QuickFilter; empty: string }> = [
  { key: "late", title: "Atrasadas", quick: "overdue", empty: "Nada atrasado. 👏" },
  { key: "soon", title: "Próximos 7 dias", quick: "soon", empty: "Nenhum prazo nesta semana." },
  { key: "later", title: "De 8 a 30 dias", quick: "later", empty: "Nada previsto." },
];

function Item({ t, i }: { t: Task; i: number }) {
  const { today, openTask } = useApp();
  const d = parseIso(t.due_date)!;
  return (
    <motion.button
      type="button"
      className="agenda-item"
      onClick={() => openTask(t.task_id)}
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: i * 0.05 }}
      whileHover={{ x: 3 }}
    >
      <span className="date-chip">
        <b>{d.getDate()}</b>
        <small>{MONTHS[d.getMonth()]}</small>
      </span>
      <span className="agenda-text">
        <span className="title">{t.title}</span>
        <span className="meta">
          <Avatar name={t.assignee || NO_ASSIGNEE} size={18} /> {t.assignee || NO_ASSIGNEE} · {relativeDue(t.due_date, today)}
        </span>
      </span>
    </motion.button>
  );
}

export function Agenda() {
  const { dash, today, setFilter } = useApp();
  const groups = agenda(dash.tasks, today);
  return (
    <Card id="deadlines">
      <CardHead title="Agenda de prazos" subtitle="O que já venceu e o que vence nas próximas semanas" />
      <div className="agenda">
        {COLUMNS.map((c) => {
          const items = groups[c.key];
          return (
            <div key={c.key} className={`agenda-col agenda-${c.key}`}>
              <div className="agenda-title">
                <span className="dot" />
                {c.title}
                <b>{items.length}</b>
              </div>
              <div className="agenda-list">
                {items.length ? items.slice(0, 5).map((t, i) => <Item key={t.task_id} t={t} i={i} />) : <div className="agenda-empty">{c.empty}</div>}
                {items.length > 5 && (
                  <button className="agenda-more" type="button" onClick={() => setFilter({ quick: c.quick, status: "" })}>
                    Ver todas as {items.length} →
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
