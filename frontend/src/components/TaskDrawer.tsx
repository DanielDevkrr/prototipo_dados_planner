import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarCheck, CalendarClock, CalendarPlus, Hash, Repeat, User, UserCheck, X } from "lucide-react";
import { useApp } from "../context";
import { NO_ASSIGNEE, NO_BUCKET } from "../lib/constants";
import { daysBetween, fmtDate, relativeDue } from "../lib/dates";
import type { Task } from "../types";
import { Avatar, PriorityBadge, StatusPill } from "./ui";

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <>
      <dt>{icon}{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** Progress from start to deadline, so the reader sees how much of the time has gone by. */
function TimeBar({ t, today }: { t: Task; today: string }) {
  const start = t.start_date || t.created_at;
  const total = start && t.due_date ? daysBetween(start, t.due_date) : null;
  const elapsed = start ? daysBetween(start, t.completed ? t.completed_at || today : today) : null;
  if (!total || total <= 0 || elapsed === null) return null;
  const p = Math.max(0, Math.min(100, (elapsed / total) * 100));
  const over = elapsed > total;
  return (
    <div className="timebar">
      <div className="timebar-head">
        <span>Tempo decorrido</span>
        <b>{over ? `${elapsed - total} dias além do prazo` : `${Math.round(p)}% do prazo`}</b>
      </div>
      <div className="timebar-track">
        <motion.div className={`timebar-fill ${over ? "over" : ""}`} initial={{ width: 0 }} animate={{ width: `${p}%` }} transition={{ duration: 0.7, delay: 0.15 }} />
      </div>
      <div className="timebar-scale"><span>{fmtDate(start)}</span><span>{fmtDate(t.due_date)}</span></div>
    </div>
  );
}

export function TaskDrawer({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { today } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!task) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [task, onClose]);

  const labels = (task?.labels || "").split(/[;,]/).map((s) => s.trim()).filter(Boolean);

  return (
    <AnimatePresence>
      {task && (
        <>
          <motion.div className="drawer-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
          >
            <button ref={closeRef} className="drawer-close" type="button" onClick={onClose} aria-label="Fechar detalhes">
              <X size={18} />
            </button>
            <div className="eyebrow">{task.bucket || NO_BUCKET}</div>
            <h2 id="drawer-title">{task.title}</h2>
            <div className="drawer-pills">
              <StatusPill status={task.normalized_status} />
              <PriorityBadge priority={task.priority} />
              {task.overdue && <span className="pill pill-late"><i />Atrasada · {relativeDue(task.due_date, today)}</span>}
            </div>
            <div className="drawer-person">
              <Avatar name={task.assignee || NO_ASSIGNEE} size={40} />
              <div>
                <small>Responsável</small>
                <strong>{task.assignee || NO_ASSIGNEE}</strong>
              </div>
            </div>
            <TimeBar t={task} today={today} />
            <dl>
              <Row icon={<CalendarClock size={15} />} label="Prazo">
                {task.due_date ? <>{fmtDate(task.due_date)}{!task.completed && <span className="task-sub"> · {relativeDue(task.due_date, today)}</span>}</> : null}
              </Row>
              <Row icon={<CalendarPlus size={15} />} label="Início">{task.start_date && fmtDate(task.start_date)}</Row>
              <Row icon={<CalendarCheck size={15} />} label="Concluída em">{task.completed_at && fmtDate(task.completed_at)}</Row>
              <Row icon={<UserCheck size={15} />} label="Concluída por">{task.completed_by}</Row>
              <Row icon={<CalendarPlus size={15} />} label="Criada em">{task.created_at && fmtDate(task.created_at)}</Row>
              <Row icon={<User size={15} />} label="Criada por">{task.created_by}</Row>
              <Row icon={<Repeat size={15} />} label="Recorrente">{task.is_recurring}</Row>
              <Row icon={<Hash size={15} />} label="ID"><span className="task-sub">{task.task_id}</span></Row>
            </dl>
            {labels.length > 0 && (
              <div className="block">
                <h3>Rótulos</h3>
                {labels.map((l) => <span key={l} className="label-chip">{l}</span>)}
              </div>
            )}
            {task.description && <div className="block"><h3>Descrição</h3>{task.description}</div>}
            {task.notes && <div className="block"><h3>Notas</h3>{task.notes}</div>}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
