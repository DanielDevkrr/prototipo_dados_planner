import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Columns3, List, Search, X } from "lucide-react";
import { useApp } from "../context";
import { NO_ASSIGNEE, NO_BUCKET, NO_PRIORITY, STATUS_ORDER, priorityRank, statusColor } from "../lib/constants";
import { MONTHS, fmtDate, parseIso, relativeDue } from "../lib/dates";
import { EMPTY_FILTERS, matchesFilters, plural, sortTasks } from "../lib/stats";
import type { Filters, Sort, SortKey, Task } from "../types";
import { Avatar, Card, CardHead, PriorityBadge, StatusPill } from "./ui";

const PAGE = 50;
const QUICK_LABEL: Record<string, string> = { open: "Em aberto", overdue: "Atrasadas", soon: "Vencem em 7 dias", later: "Vencem em 8–30 dias" };
const COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "title", label: "Atividade" },
  { key: "bucket", label: "Categoria" },
  { key: "assignee", label: "Responsável" },
  { key: "normalized_status", label: "Status" },
  { key: "due_date", label: "Prazo" },
  { key: "priority", label: "Prioridade" },
];

function unique(values: string[], byPriority = false) {
  return [...new Set(values)].sort((a, b) => (byPriority ? priorityRank(a) - priorityRank(b) : a.localeCompare(b, "pt-BR")));
}

function DueCell({ t }: { t: Task }) {
  const { today } = useApp();
  return (
    <>
      <span className={t.overdue ? "late-date" : t.due_soon ? "soon-date" : ""}>{fmtDate(t.due_date)}</span>
      {!t.completed && t.due_date && <div className="task-sub">{relativeDue(t.due_date, today)}</div>}
    </>
  );
}

function TaskTable({ rows, sort, onSort }: { rows: Task[]; sort: Sort; onSort: (k: SortKey) => void }) {
  const { openTask } = useApp();
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                onClick={() => onSort(c.key)}
                className={sort.key === c.key ? `sorted ${sort.dir === -1 ? "desc" : ""}` : ""}
                aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? rows.map((t) => (
            <tr key={t.task_id} tabIndex={0} onClick={() => openTask(t.task_id)} onKeyDown={(e) => e.key === "Enter" && openTask(t.task_id)}>
              <td>
                <div className="task-name" title={t.title}>{t.title}</div>
                <div className="task-sub">{t.labels || t.task_id}</div>
              </td>
              <td>{t.bucket || NO_BUCKET}</td>
              <td>
                <span className="person-cell"><Avatar name={t.assignee || NO_ASSIGNEE} size={22} />{t.assignee || NO_ASSIGNEE}</span>
              </td>
              <td><StatusPill status={t.normalized_status} /></td>
              <td><DueCell t={t} /></td>
              <td><PriorityBadge priority={t.priority} /></td>
            </tr>
          )) : (
            <tr><td colSpan={6}><div className="empty-state">Nenhuma atividade corresponde aos filtros.</div></td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function KanbanCard({ t }: { t: Task }) {
  const { today, openTask } = useApp();
  const d = parseIso(t.due_date);
  return (
    <motion.button
      layout
      layoutId={t.task_id}
      type="button"
      className={`kanban-card ${t.overdue ? "is-late" : ""}`}
      onClick={() => openTask(t.task_id)}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.25 }}
      whileHover={{ y: -2 }}
    >
      <span className="kanban-bucket">{t.bucket || NO_BUCKET}</span>
      <span className="kanban-title">{t.title}</span>
      {t.labels && (
        <span className="kanban-labels">
          {t.labels.split(/[;,]/).map((l) => l.trim()).filter(Boolean).map((l) => <span key={l} className="label-chip">{l}</span>)}
        </span>
      )}
      <span className="kanban-foot">
        <Avatar name={t.assignee || NO_ASSIGNEE} size={22} />
        <PriorityBadge priority={t.priority} />
        {d && (
          <span className={`kanban-due ${t.overdue ? "late" : t.due_soon ? "soon" : ""}`} title={t.completed ? "" : relativeDue(t.due_date, today)}>
            {d.getDate()} {MONTHS[d.getMonth()]}
          </span>
        )}
      </span>
    </motion.button>
  );
}

function Kanban({ rows }: { rows: Task[] }) {
  const cols = [...STATUS_ORDER].filter((s) => s !== "Não definido" || rows.some((t) => t.normalized_status === s));
  return (
    <LayoutGroup>
      <div className="kanban">
        {cols.map((s) => {
          const items = rows.filter((t) => t.normalized_status === s);
          return (
            <div key={s} className="kanban-col">
              <div className="kanban-head">
                <i style={{ background: statusColor(s) }} />
                {s}
                <b>{items.length}</b>
              </div>
              <div className="kanban-list">
                <AnimatePresence mode="popLayout">
                  {items.map((t) => <KanbanCard key={t.task_id} t={t} />)}
                </AnimatePresence>
                {!items.length && <div className="agenda-empty">Vazio</div>}
              </div>
            </div>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

export function TasksSection() {
  const { dash, today, filters, setFilter } = useApp();
  const [sort, setSort] = useState<Sort>({ key: "due_date", dir: 1 });
  const [view, setView] = useState<"list" | "board">(() => (localStorage.getItem("tasks-view") as "list" | "board") || "list");
  const [shown, setShown] = useState(PAGE);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setShown(PAGE), [filters]);
  useEffect(() => localStorage.setItem("tasks-view", view), [view]);
  // "/" jumps to the search box, like in many web apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const tasks = dash.tasks;
  const rows = useMemo(() => sortTasks(tasks.filter((t) => matchesFilters(t, filters, today)), sort), [tasks, filters, today, sort]);
  const options = useMemo(() => ({
    priority: unique(tasks.map((t) => t.priority || NO_PRIORITY), true),
    assignee: unique(tasks.map((t) => t.assignee || NO_ASSIGNEE)),
    bucket: unique(tasks.map((t) => t.bucket || NO_BUCKET)),
  }), [tasks]);

  const chips: Array<[keyof Filters, string]> = [];
  if (filters.quick) chips.push(["quick", QUICK_LABEL[filters.quick]]);
  if (filters.status) chips.push(["status", `Status: ${filters.status}`]);
  if (filters.priority) chips.push(["priority", `Prioridade: ${filters.priority}`]);
  if (filters.assignee) chips.push(["assignee", `Responsável: ${filters.assignee}`]);
  if (filters.bucket) chips.push(["bucket", `Categoria: ${filters.bucket}`]);
  if (filters.q) chips.push(["q", `Busca: “${filters.q}”`]);

  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }));
  const visible = view === "list" ? rows.slice(0, shown) : rows;

  return (
    <Card id="tasks">
      <CardHead
        title="Atividades do plano"
        subtitle="Busque, filtre e clique em uma tarefa para ver os detalhes"
        right={
          <div className="segmented" role="tablist" aria-label="Visualização">
            {([["list", "Lista", List], ["board", "Quadro", Columns3]] as const).map(([key, label, Icon]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? "on" : ""} onClick={() => setView(key)}>
                {view === key && <motion.span layoutId="seg-pill" className="seg-pill" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        }
      />
      <div className="filters">
        <label className="search-box">
          <Search size={16} />
          <input
            ref={searchRef}
            type="search"
            value={filters.q}
            placeholder="Buscar atividade, categoria, responsável ou rótulo…"
            onChange={(e) => setFilter({ q: e.target.value }, false)}
          />
          <kbd>/</kbd>
        </label>
        <select aria-label="Status" value={filters.status} onChange={(e) => setFilter({ status: e.target.value }, false)}>
          <option value="">Todos os status</option>
          {STATUS_ORDER.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Prioridade" value={filters.priority} onChange={(e) => setFilter({ priority: e.target.value }, false)}>
          <option value="">Todas as prioridades</option>
          {options.priority.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Responsável" value={filters.assignee} onChange={(e) => setFilter({ assignee: e.target.value }, false)}>
          <option value="">Todos os responsáveis</option>
          {options.assignee.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Categoria" value={filters.bucket} onChange={(e) => setFilter({ bucket: e.target.value }, false)}>
          <option value="">Todas as categorias</option>
          {options.bucket.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <AnimatePresence initial={false}>
        {chips.length > 0 && (
          <motion.div className="chips" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            {chips.map(([k, label]) => (
              <motion.button key={k} layout type="button" className="chip" onClick={() => setFilter({ [k]: "" }, false)}>
                {label}
                <X size={12} />
              </motion.button>
            ))}
            <button type="button" className="chip chip-clear" onClick={() => setFilter(EMPTY_FILTERS, false)}>Limpar tudo</button>
          </motion.div>
        )}
      </AnimatePresence>

      {view === "list" ? <TaskTable rows={visible} sort={sort} onSort={onSort} /> : <Kanban rows={visible} />}

      <div className="table-footer">
        <span>
          {plural(rows.length, "atividade encontrada", "atividades encontradas")}
          {rows.length !== tasks.length && ` de ${tasks.length}`}
        </span>
        {view === "list" && rows.length > shown && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setShown((n) => n + PAGE)}>
            Mostrar mais {Math.min(PAGE, rows.length - shown)}
          </button>
        )}
      </div>
    </Card>
  );
}
