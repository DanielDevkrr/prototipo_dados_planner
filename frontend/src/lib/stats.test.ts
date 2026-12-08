import { describe, expect, it } from "vitest";
import type { Dashboard, HistoryPoint, Task } from "../types";
import { daysBetween, relativeDue, addDays } from "./dates";
import {
  EMPTY_FILTERS, agenda, bucketProgress, headline, health, insights, kpiDelta, kpiSeries,
  matchesFilters, openByPriority, sortTasks, statusBreakdown, workload,
} from "./stats";
import { buildTimeline } from "./timeline";

const TODAY = "2026-03-10";

function task(p: Partial<Task>): Task {
  return {
    task_id: "T", source_id: "", title: "Tarefa", bucket: "", goal: "", status: "Em andamento", priority: "",
    assignee: "", created_by: "", created_at: "", due_date: "", start_date: "", is_recurring: "", source_overdue: "",
    completed_at: "", completed_by: "", description: "", labels: "", notes: "", imported_at: "", snapshot_date: "",
    normalized_status: "Em andamento", completed: false, overdue: false, due_soon: false, ...p,
  };
}

const TASKS: Task[] = [
  task({ task_id: "a", title: "Alfa", assignee: "Ana", bucket: "Testes", priority: "Urgente", due_date: "2026-03-01", overdue: true }),
  task({ task_id: "b", title: "Beta", assignee: "Ana", bucket: "Testes", priority: "Importante", due_date: "2026-03-05", overdue: true }),
  task({ task_id: "c", title: "Gama", assignee: "Bruno", bucket: "Docs", priority: "Média", due_date: "2026-03-12", due_soon: true }),
  task({ task_id: "d", title: "Delta", assignee: "Bruno", bucket: "Docs", priority: "Baixa", due_date: "2026-03-25", normalized_status: "Bloqueado", labels: "Bloqueado" }),
  task({ task_id: "e", title: "Épsilon", assignee: "Carla", bucket: "Docs", priority: "Média", due_date: "2026-03-02", status: "Concluída", normalized_status: "Concluído", completed: true, completed_at: "2026-03-01" }),
];

const DASH: Dashboard = {
  as_of: TODAY, total: 5, active: 4, completed: 1, completion_pct: 20, overdue: 2, blocked: 1, due_soon: 1,
  status_counts: {}, priorities: {}, buckets: {}, attention: [], tasks: TASKS, imports: [], snapshot_dates: [], is_demo: false,
};

const HISTORY: HistoryPoint[] = [
  { date: "2026-02-24", total: 4, completed: 0, overdue: 0, blocked: 0, completion_pct: 0 },
  { date: "2026-03-03", total: 5, completed: 1, overdue: 1, blocked: 1, completion_pct: 20 },
  { date: TODAY, total: 5, completed: 1, overdue: 2, blocked: 1, completion_pct: 20 },
];

describe("dates", () => {
  it("counts days and describes deadlines", () => {
    expect(daysBetween("2026-03-10", "2026-03-12")).toBe(2);
    expect(daysBetween("2026-03-01", "lixo")).toBeNull();
    expect(addDays("2026-02-27", 3)).toBe("2026-03-02");
    expect(relativeDue("2026-03-10", TODAY)).toBe("vence hoje");
    expect(relativeDue("2026-03-11", TODAY)).toBe("vence amanhã");
    expect(relativeDue("2026-03-05", TODAY)).toBe("venceu há 5 dias");
  });
});

describe("health", () => {
  it("grades by overdue share and blockers", () => {
    expect(health({ active: 10, overdue: 0, blocked: 0 }).level).toBe("ok");
    expect(health({ active: 10, overdue: 1, blocked: 0 }).level).toBe("warn");
    expect(health({ active: 10, overdue: 0, blocked: 1 }).level).toBe("warn");
    expect(health({ active: 4, overdue: 1, blocked: 0 }).level).toBe("bad");
    expect(health({ active: 10, overdue: 0, blocked: 3 }).level).toBe("bad");
    expect(health({ active: 0, overdue: 0, blocked: 0 }).level).toBe("ok");
  });
});

describe("KPI deltas", () => {
  it("compares the live numbers with the previous snapshot", () => {
    expect(kpiDelta(DASH, HISTORY, "overdue")).toEqual({ value: 1, since: "2026-03-03" });
    expect(kpiDelta(DASH, HISTORY, "open")).toEqual({ value: 0, since: "2026-03-03" });
    expect(kpiDelta(DASH, HISTORY.slice(0, 1), "overdue")).toBeNull();
    expect(kpiSeries(HISTORY, "open")).toEqual([4, 4, 4]);
    expect(kpiSeries(HISTORY, "completed", 2)).toEqual([1, 1]);
  });
});

describe("summary text", () => {
  it("builds a headline and insights in plain Portuguese", () => {
    const flat = (parts: ReturnType<typeof headline>) => parts.map((p) => (typeof p === "string" ? p : p.b)).join("");
    expect(flat(headline(DASH))).toBe("O plano está 20% concluído e precisa de atenção: 2 atrasos e 1 bloqueio.");
    const text = insights(DASH, HISTORY).map((i) => flat(i.text));
    expect(text[0]).toBe("Taxa de conclusão estável desde 03/03.");
    expect(text[1]).toContain("2 tarefas atrasadas");
    expect(text[1]).toContain("“Alfa”");
    expect(text.some((t) => t.startsWith("Ana concentra 2 das 2"))).toBe(true);
  });
});

describe("breakdowns", () => {
  it("orders status, priority, people and buckets", () => {
    expect(statusBreakdown(TASKS).map((r) => r.status)).toEqual(["Concluído", "Em andamento", "Bloqueado"]);
    expect(openByPriority(TASKS).map((r) => r.priority)).toEqual(["Urgente", "Importante", "Média", "Baixa"]);
    const w = workload(TASKS);
    expect(w[0]).toMatchObject({ name: "Ana", late: 2, open: 2, done: 0 });
    expect(w.find((x) => x.name === "Carla")).toMatchObject({ done: 1, open: 0 });
    expect(bucketProgress(TASKS)[0]).toMatchObject({ bucket: "Docs", done: 1, total: 3, pct: 33 });
  });

  it("splits the agenda into late, this week and later", () => {
    const g = agenda(TASKS, TODAY);
    expect(g.late.map((t) => t.task_id)).toEqual(["a", "b"]);
    expect(g.soon.map((t) => t.task_id)).toEqual(["c"]);
    expect(g.later.map((t) => t.task_id)).toEqual(["d"]);
  });
});

describe("filters and sorting", () => {
  it("combines quick filters, fields and search", () => {
    const ids = (f: Partial<typeof EMPTY_FILTERS>) =>
      TASKS.filter((t) => matchesFilters(t, { ...EMPTY_FILTERS, ...f }, TODAY)).map((t) => t.task_id);
    expect(ids({ quick: "overdue" })).toEqual(["a", "b"]);
    expect(ids({ quick: "open", assignee: "Bruno" })).toEqual(["c", "d"]);
    expect(ids({ quick: "later" })).toEqual(["d"]);
    expect(ids({ q: "épsi" })).toEqual(["e"]);
    expect(ids({ status: "Bloqueado" })).toEqual(["d"]);
  });

  it("puts open work first when sorting by deadline", () => {
    expect(sortTasks(TASKS, { key: "due_date", dir: 1 }).map((t) => t.task_id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(sortTasks(TASKS, { key: "priority", dir: 1 })[0].task_id).toBe("a");
    expect(sortTasks(TASKS, { key: "title", dir: -1 })[0].title).toBe("Gama");
  });
});

describe("timeline", () => {
  it("places bars in the window and marks late stretches", () => {
    const m = buildTimeline(TASKS, TODAY, { before: 28, after: 42 });
    const bars = m.groups.flatMap((g) => g.bars);
    expect(bars).toHaveLength(5);
    const a = bars.find((b) => b.task.task_id === "a")!;
    expect(a.late).toBeDefined();
    expect(a.late!.x1).toBeCloseTo(m.todayX + 0.5 / 70, 5);
    expect(bars.find((b) => b.task.task_id === "c")!.late).toBeUndefined();
    expect(m.todayX).toBeGreaterThan(0.39);
    expect(m.todayX).toBeLessThan(0.41);
    expect(buildTimeline(TASKS, TODAY, { openOnly: true }).groups.flatMap((g) => g.bars)).toHaveLength(4);
  });

  it("skips tasks outside the window or without dates", () => {
    const m = buildTimeline([task({ task_id: "x", due_date: "2025-01-01" }), task({ task_id: "y" })], TODAY);
    expect(m.groups).toHaveLength(0);
    expect(m.hidden).toBe(2);
  });
});
