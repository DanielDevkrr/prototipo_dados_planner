/**
 * Pure functions that turn API data into what the screen shows. No React here,
 * so everything is easy to unit test (see stats.test.ts).
 */
import type { Dashboard, Filters, HistoryPoint, Sort, Task } from "../types";
import { NO_ASSIGNEE, NO_BUCKET, NO_PRIORITY, STATUS_ORDER, priorityRank, statusRank } from "./constants";
import { daysBetween, relativeDue, shortDate } from "./dates";

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const pct = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

// ------------------------------------------------------------------ health

export type HealthLevel = "ok" | "warn" | "bad";

export function health(d: Pick<Dashboard, "active" | "overdue" | "blocked">): { level: HealthLevel; label: string } {
  const share = d.active ? d.overdue / d.active : 0;
  if (share >= 0.25 || d.blocked >= 3) return { level: "bad", label: "Crítico" };
  if (share >= 0.1 || d.blocked >= 1) return { level: "warn", label: "Atenção" };
  return { level: "ok", label: "No caminho" };
}

// ------------------------------------------------------------------ KPI deltas & series

export type KpiKey = "total" | "open" | "completed" | "overdue" | "blocked";

export function historyValue(h: HistoryPoint, key: KpiKey): number {
  return key === "open" ? h.total - h.completed : h[key];
}

export function currentValue(d: Dashboard, key: KpiKey): number {
  return key === "open" ? d.active : d[key];
}

/** Change against the previous snapshot; the latest snapshot is today's import itself. */
export function kpiDelta(d: Dashboard, history: HistoryPoint[], key: KpiKey): { value: number; since: string } | null {
  if (history.length < 2) return null;
  const prev = history[history.length - 2];
  return { value: currentValue(d, key) - historyValue(prev, key), since: prev.date };
}

export function kpiSeries(history: HistoryPoint[], key: KpiKey, max = 8): number[] {
  return history.slice(-max).map((h) => historyValue(h, key));
}

// ------------------------------------------------------------------ insights

export type Tone = "info" | "ok" | "warn" | "bad";
/** A sentence made of plain strings and bold fragments. */
export type Rich = Array<string | { b: string }>;
export interface Insight {
  tone: Tone;
  text: Rich;
}

function countBy<T>(items: T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return m;
}

function top(m: Map<string, number>): [string, number] | undefined {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))[0];
}

export function headline(d: Dashboard): Rich {
  const h = health(d);
  if (!d.total) return ["Nenhuma tarefa importada ainda."];
  const tail: Rich =
    h.level === "ok"
      ? [" e está ", { b: "no caminho" }, "."]
      : [
          " e precisa de atenção: ",
          { b: plural(d.overdue, "atraso", "atrasos") },
          " e ",
          { b: plural(d.blocked, "bloqueio", "bloqueios") },
          ".",
        ];
  return ["O plano está ", { b: `${d.completion_pct}% concluído` }, ...tail];
}

export function insights(d: Dashboard, history: HistoryPoint[]): Insight[] {
  const out: Insight[] = [];
  const tasks = d.tasks;
  const prev = history.length > 1 ? history[history.length - 2] : null;
  if (prev) {
    const delta = d.completion_pct - prev.completion_pct;
    const done = d.completed - prev.completed;
    out.push({
      tone: delta >= 0 ? "ok" : "warn",
      text:
        delta === 0
          ? [`Taxa de conclusão estável desde ${shortDate(prev.date)}.`]
          : [
              "Desde ",
              shortDate(prev.date),
              ": ",
              { b: `${delta > 0 ? "+" : ""}${delta} p.p.` },
              " na taxa de conclusão",
              done > 0 ? ` (${plural(done, "tarefa concluída", "tarefas concluídas")})` : "",
              ".",
            ],
    });
  }

  const late = tasks.filter((t) => t.overdue).sort((a, b) => a.due_date.localeCompare(b.due_date));
  if (late.length) {
    out.push({
      tone: "bad",
      text: [
        { b: plural(late.length, "tarefa atrasada", "tarefas atrasadas") },
        `. A mais antiga é “${late[0].title}”, que ${relativeDue(late[0].due_date, d.as_of)}.`,
      ],
    });
  } else if (d.total) {
    out.push({ tone: "ok", text: ["Nenhuma tarefa atrasada. Bom sinal!"] });
  }

  const blocked = tasks.filter((t) => t.normalized_status === "Bloqueado");
  if (blocked.length) {
    const names = blocked.slice(0, 2).map((t) => `“${t.title}”`).join(" e ");
    out.push({
      tone: "warn",
      text: [{ b: plural(blocked.length, "bloqueio", "bloqueios") }, ` pedindo ação: ${names}${blocked.length > 2 ? " e outros" : ""}.`],
    });
  }

  const topLate = top(countBy(late, (t) => t.assignee || NO_ASSIGNEE));
  if (topLate && late.length > 1 && topLate[1] > 1) {
    out.push({
      tone: "warn",
      text: [{ b: topLate[0] }, ` concentra ${topLate[1]} das ${late.length} tarefas atrasadas — vale conversar sobre prioridades.`],
    });
  } else {
    const topOpen = top(countBy(tasks.filter((t) => !t.completed), (t) => t.assignee || NO_ASSIGNEE));
    if (topOpen) out.push({ tone: "info", text: [{ b: topOpen[0] }, ` tem a maior carga em aberto: ${plural(topOpen[1], "tarefa", "tarefas")}.`] });
  }

  if (d.due_soon) {
    out.push({ tone: "info", text: [{ b: plural(d.due_soon, "tarefa vence", "tarefas vencem") }, " nos próximos 7 dias."] });
  }
  return out;
}

// ------------------------------------------------------------------ breakdowns

export function statusBreakdown(tasks: Task[]): Array<{ status: string; count: number; pct: number }> {
  const counts = countBy(tasks, (t) => t.normalized_status);
  const order = [...STATUS_ORDER, ...[...counts.keys()].filter((k) => !(STATUS_ORDER as readonly string[]).includes(k))];
  return order
    .filter((s) => counts.get(s))
    .map((s) => ({ status: s, count: counts.get(s)!, pct: pct(counts.get(s)!, tasks.length) }));
}

export function openByPriority(tasks: Task[]): Array<{ priority: string; count: number }> {
  const counts = countBy(tasks.filter((t) => !t.completed), (t) => t.priority || NO_PRIORITY);
  return [...counts.entries()]
    .sort((a, b) => priorityRank(a[0]) - priorityRank(b[0]))
    .map(([priority, count]) => ({ priority, count }));
}

export interface Workload {
  name: string;
  done: number;
  onTrack: number;
  late: number;
  open: number;
  total: number;
}

export function workload(tasks: Task[], limit = 10): Workload[] {
  const m = new Map<string, Workload>();
  for (const t of tasks) {
    const name = t.assignee || NO_ASSIGNEE;
    const w = m.get(name) ?? { name, done: 0, onTrack: 0, late: 0, open: 0, total: 0 };
    if (t.completed) w.done++;
    else if (t.overdue) w.late++;
    else w.onTrack++;
    w.total++;
    w.open = w.onTrack + w.late;
    m.set(name, w);
  }
  return [...m.values()]
    .sort((a, b) => b.open - a.open || b.late - a.late || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, limit);
}

export function bucketProgress(tasks: Task[], limit = 10): Array<{ bucket: string; done: number; total: number; pct: number }> {
  const m = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    const b = m.get(t.bucket || NO_BUCKET) ?? { done: 0, total: 0 };
    b.total++;
    if (t.completed) b.done++;
    m.set(t.bucket || NO_BUCKET, b);
  }
  return [...m.entries()]
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "pt-BR"))
    .slice(0, limit)
    .map(([bucket, b]) => ({ bucket, ...b, pct: pct(b.done, b.total) }));
}

export function agenda(tasks: Task[], today: string) {
  const open = tasks.filter((t) => !t.completed && t.due_date);
  const byDate = (a: Task, b: Task) => a.due_date.localeCompare(b.due_date) || priorityRank(a.priority) - priorityRank(b.priority);
  const inDays = (t: Task) => daysBetween(today, t.due_date) ?? Infinity;
  return {
    late: open.filter((t) => t.overdue).sort(byDate),
    soon: open.filter((t) => t.due_soon).sort(byDate),
    later: open.filter((t) => inDays(t) > 7 && inDays(t) <= 30).sort(byDate),
  };
}

// ------------------------------------------------------------------ filtering & sorting

export const EMPTY_FILTERS: Filters = { quick: "", status: "", priority: "", assignee: "", bucket: "", q: "" };

export function matchesFilters(t: Task, f: Filters, today: string): boolean {
  const inDays = daysBetween(today, t.due_date);
  const quickOk =
    f.quick === "open" ? !t.completed
    : f.quick === "overdue" ? t.overdue
    : f.quick === "soon" ? t.due_soon
    : f.quick === "later" ? !t.completed && inDays !== null && inDays > 7 && inDays <= 30
    : true;
  const q = f.q.trim().toLocaleLowerCase("pt-BR");
  return (
    quickOk &&
    (!f.status || t.normalized_status === f.status) &&
    (!f.priority || (t.priority || NO_PRIORITY) === f.priority) &&
    (!f.assignee || (t.assignee || NO_ASSIGNEE) === f.assignee) &&
    (!f.bucket || (t.bucket || NO_BUCKET) === f.bucket) &&
    (!q || [t.title, t.bucket, t.assignee, t.labels, t.notes, t.task_id].join(" ").toLocaleLowerCase("pt-BR").includes(q))
  );
}

export function sortTasks(tasks: Task[], { key, dir }: Sort): Task[] {
  const val = (t: Task): number | string => {
    if (key === "priority") return priorityRank(t.priority);
    if (key === "normalized_status") return statusRank(t.normalized_status);
    if (key === "due_date") return t.due_date || "9999";
    return (t[key] || "").toLocaleLowerCase("pt-BR");
  };
  return [...tasks].sort((a, b) => {
    // Open work first when sorting by deadline: finished tasks are rarely what you are looking for.
    if (key === "due_date" && a.completed !== b.completed) return a.completed ? 1 : -1;
    const va = val(a);
    const vb = val(b);
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "pt-BR");
    return c * dir || a.title.localeCompare(b.title, "pt-BR");
  });
}

export function activeFilterCount(f: Filters): number {
  return Object.values(f).filter(Boolean).length;
}
