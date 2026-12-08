import type { Dashboard, HistoryPoint, ImportResult, Task } from "../types";

/** Present only in the standalone report file (/api/report.html): data embedded, no server. */
interface ReportData {
  dashboard: Dashboard;
  history: HistoryPoint[];
  generated_at: string;
}
const REPORT = (window as unknown as { __REPORT_DATA__?: ReportData }).__REPORT_DATA__;

export const isReport = Boolean(REPORT);
export const reportGeneratedAt = REPORT?.generated_at ?? "";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

const TEXT_FIELDS = [
  "task_id", "source_id", "title", "bucket", "goal", "status", "priority", "assignee", "created_by",
  "created_at", "due_date", "start_date", "is_recurring", "source_overdue", "completed_at", "completed_by",
  "description", "labels", "notes", "imported_at", "snapshot_date", "normalized_status",
] as const;

/** Old databases may hold NULLs: make every text field a string so the UI never checks. */
function normalizeTask(raw: Record<string, unknown>): Task {
  const t = { ...raw } as Record<string, unknown>;
  for (const f of TEXT_FIELDS) t[f] = t[f] == null ? "" : String(t[f]);
  return t as unknown as Task;
}

export async function fetchDashboard(): Promise<Dashboard> {
  const d = REPORT ? structuredClone(REPORT.dashboard) : await getJson<Dashboard>("/api/dashboard");
  d.tasks = (d.tasks as unknown as Record<string, unknown>[]).map(normalizeTask);
  return d;
}

export const fetchHistory = async () => (REPORT ? REPORT.history : getJson<HistoryPoint[]>("/api/history"));

export async function uploadPlanner(file: File): Promise<ImportResult> {
  const form = new FormData();
  form.append("file", file);
  const r = await fetch("/api/import", { method: "POST", body: form });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { detail?: string }).detail || "Falha ao importar o arquivo.");
  return body as ImportResult;
}
