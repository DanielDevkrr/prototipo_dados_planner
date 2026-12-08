/** Shapes returned by the FastAPI backend (app.py). */

export interface Task {
  task_id: string;
  source_id: string;
  title: string;
  bucket: string;
  goal: string;
  status: string;
  priority: string;
  assignee: string;
  created_by: string;
  created_at: string;
  due_date: string;
  start_date: string;
  is_recurring: string;
  source_overdue: string;
  completed_at: string;
  completed_by: string;
  description: string;
  labels: string;
  notes: string;
  imported_at: string;
  snapshot_date: string;
  // computed by the API
  normalized_status: string;
  completed: boolean;
  overdue: boolean;
  due_soon: boolean;
}

export interface ImportRecord {
  import_id: number;
  filename: string;
  imported_at: string;
  rows_read: number;
  rows_loaded: number;
  warnings: string;
  is_demo: number;
}

export interface Dashboard {
  as_of: string;
  total: number;
  active: number;
  completed: number;
  completion_pct: number;
  overdue: number;
  blocked: number;
  due_soon: number;
  status_counts: Record<string, number>;
  priorities: Record<string, number>;
  buckets: Record<string, number>;
  attention: Task[];
  tasks: Task[];
  imports: ImportRecord[];
  snapshot_dates: string[];
  is_demo: boolean;
}

export interface HistoryPoint {
  date: string;
  total: number;
  completed: number;
  overdue: number;
  blocked: number;
  completion_pct: number;
}

export interface ImportResult {
  ok: boolean;
  filename: string;
  rows_read: number;
  rows_loaded: number;
  snapshot_date: string;
  warnings: string[];
}

export type QuickFilter = "" | "open" | "overdue" | "soon" | "later";

export interface Filters {
  quick: QuickFilter;
  status: string;
  priority: string;
  assignee: string;
  bucket: string;
  q: string;
}

export type SortKey = "title" | "bucket" | "assignee" | "normalized_status" | "due_date" | "priority";

export interface Sort {
  key: SortKey;
  dir: 1 | -1;
}
